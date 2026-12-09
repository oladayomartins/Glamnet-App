import { prisma } from "./prisma";
import { paymentGateway, PaymentError } from "./payments";
import { BookingError } from "./booking-service";
import { mustHoldPayout } from "./held-payouts";
import { MAX_TIP_MINOR } from "@/lib/domain/settlement";
import { formatMoney } from "@/lib/domain/pricing";
import { siteUrl } from "@/lib/site";

/**
 * A tip after the job, given with the review.
 *
 * The booking's own card hold is captured at the PIN release, before the
 * customer rates the work, so a tip added afterwards is a payment of its own:
 * a one-off Stripe Checkout, captured straight away, then transferred to the
 * vendor in full. It is kept apart from the booking's charge (tipMinor,
 * providerPayoutMinor) so refunds and dispute rulings on that charge never
 * try to take back more than it held.
 *
 *   start   → a Checkout page for the amount; the customer pays there.
 *   confirm → once Stripe says it's paid (the page they return to, or the
 *             webhook), record it and pay the vendor — or, if they can't be
 *             paid yet, leave it for releaseHeldTips once they can.
 */

/** Bookings a tip can be added to: the work is done and paid for. */
const TIPPABLE_STATUSES = ["PAYMENT_RELEASED", "REVIEWED"];

export async function startTip(bookingId: string, customerId: string, amountMinor: number) {
  if (!Number.isInteger(amountMinor) || amountMinor < 100 || amountMinor > MAX_TIP_MINOR) {
    throw new BookingError(`A tip must be between £1 and ${formatMoney(MAX_TIP_MINOR)}.`, "INVALID_TRANSITION", 422);
  }
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { customer: { select: { email: true } }, provider: { select: { name: true } } },
  });
  if (!booking || booking.customerId !== customerId) {
    throw new BookingError("Booking not found.", "NOT_FOUND", 404);
  }
  if (!booking.providerId || !TIPPABLE_STATUSES.includes(booking.status)) {
    throw new BookingError("You can add a tip once the job is done.", "INVALID_TRANSITION", 409);
  }
  if (booking.reviewTipPaidAt) {
    throw new BookingError("You've already tipped for this booking — thank you.", "INVALID_TRANSITION", 409);
  }

  const now = new Date();
  const base = `${siteUrl()}/bookings/${booking.id}`;
  const name = booking.provider?.name ?? "your vendor";
  try {
    const checkout = await paymentGateway().createCheckout({
      // Per attempt: a customer who backs out and picks another amount gets a
      // fresh page rather than a replay of the old one.
      reference: `tip-${booking.id}-${now.getTime()}`,
      amountMinor,
      name: `Tip for ${name}`,
      description: "100% goes to them.",
      customerEmail: booking.customer.email,
      successUrl: `${base}?tip=paid`,
      cancelUrl: `${base}?tip=cancelled`,
      expiresAt: new Date(now.getTime() + 31 * 60_000),
      metadata: { tipBookingId: booking.id },
    });
    await prisma.booking.updateMany({
      where: { id: booking.id, reviewTipPaidAt: null },
      data: { reviewTipCheckoutId: checkout.sessionId, reviewTipPendingMinor: amountMinor },
    });
    return { url: checkout.url };
  } catch (error) {
    if (error instanceof PaymentError) {
      throw new BookingError(`We couldn't start the tip payment: ${error.message}`, "INVALID_TRANSITION", 502);
    }
    throw error;
  }
}

/**
 * Record a tip once Stripe says it's paid, and pay the vendor. Safe to call
 * repeatedly, and from the return page and the webhook at once: only the
 * first call to see it paid records it.
 */
export async function confirmTip(bookingId: string): Promise<"PAID" | "PENDING" | "NONE"> {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) return "NONE";
  if (booking.reviewTipPaidAt) return "PAID";
  if (!booking.reviewTipCheckoutId) return "NONE";

  const state = await paymentGateway().checkoutState(booking.reviewTipCheckoutId);
  if (!state.paid) {
    if (!state.expired) return "PENDING";
    // Ran out unpaid: forget it, so the page stops asking Stripe about it.
    await prisma.booking.updateMany({
      where: { id: booking.id, reviewTipPaidAt: null, reviewTipCheckoutId: booking.reviewTipCheckoutId },
      data: { reviewTipCheckoutId: "", reviewTipPendingMinor: 0 },
    });
    return "NONE";
  }

  const claimed = await prisma.booking.updateMany({
    where: { id: booking.id, reviewTipPaidAt: null, reviewTipCheckoutId: booking.reviewTipCheckoutId },
    data: {
      reviewTipMinor: booking.reviewTipPendingMinor,
      reviewTipPendingMinor: 0,
      reviewTipPaymentIntentId: state.paymentIntentId,
      reviewTipPaidAt: new Date(),
    },
  });
  if (claimed.count === 0) return "PAID";

  await prisma.bookingStatusEvent.create({
    data: {
      bookingId: booking.id,
      fromStatus: booking.status,
      toStatus: booking.status,
      actor: "CUSTOMER",
      note: `Tipped ${formatMoney(booking.reviewTipPendingMinor)} after the job.`,
    },
  });
  if (booking.providerId) {
    await prisma.notification.create({
      data: {
        bookingId: booking.id,
        audience: "PROVIDER",
        channel: "PUSH",
        bookingType: booking.bookingType,
        title: "You've been tipped",
        body: `Your client added a ${formatMoney(booking.reviewTipPendingMinor)} tip. All of it is yours.`,
      },
    });
    await releaseHeldTips(booking.providerId, booking.id);
  }
  return "PAID";
}

/**
 * Transfer paid tips a vendor hasn't received yet — at once when a tip comes
 * in, and again when a vendor who couldn't be paid becomes payable. A refused
 * transfer is logged and left for the next call.
 */
export async function releaseHeldTips(providerId: string, onlyBookingId?: string) {
  const gateway = paymentGateway();
  const provider = await prisma.provider.findUnique({
    where: { id: providerId },
    select: { isVerified: true, stripeAccountId: true, payoutsEnabled: true },
  });
  if (!provider || mustHoldPayout(provider, gateway.mode)) return 0;

  const owed = await prisma.booking.findMany({
    where: {
      providerId,
      reviewTipPaidAt: { not: null },
      reviewTipTransferId: "",
      reviewTipMinor: { gt: 0 },
      ...(onlyBookingId ? { id: onlyBookingId } : {}),
    },
    select: { id: true, reviewTipMinor: true, reviewTipPaymentIntentId: true },
  });

  let released = 0;
  for (const tip of owed) {
    try {
      const { transferId } = await gateway.transferTip({
        bookingId: tip.id,
        paymentIntentId: tip.reviewTipPaymentIntentId,
        destinationAccountId: provider.stripeAccountId || `sim_acct_${providerId}`,
        amountMinor: tip.reviewTipMinor,
      });
      await prisma.booking.updateMany({
        where: { id: tip.id, reviewTipTransferId: "" },
        data: { reviewTipTransferId: transferId },
      });
      released += 1;
    } catch (error) {
      if (error instanceof PaymentError) {
        console.error(`Tip transfer for booking ${tip.id} refused: ${error.message}`);
        continue;
      }
      throw error;
    }
  }
  return released;
}
