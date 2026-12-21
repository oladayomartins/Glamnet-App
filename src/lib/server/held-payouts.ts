import { prisma } from "./prisma";
import { paymentGateway, PaymentError, type PaymentMode } from "./payments";
import { disputedAmountsOf } from "@/lib/domain/payment-rules";
import { releaseHeldTips } from "./tips";
import { voucherAppliedToBooking } from "./gift-vouchers";
import { syncPortfolioCheck } from "./portfolio-check";

/**
 * Earnings GLAMNET keeps back for a vendor who can't be paid yet.
 *
 * Vendors don't need the Verified badge to be paid: Stripe Connect checks
 * their ID and bank when they link it, and that is the gate. Until then — or
 * while a vendor is taken offline (rejected or suspended) — they still close
 * jobs and the client's card is captured on the PIN as normal (a card hold
 * can't wait: Stripe drops it after about seven days). Only the vendor's
 * transfer waits. The booking is marked `payoutHeld`, and every held payout
 * goes out the moment the vendor has a bank that can receive it.
 *
 * A refund or dispute on a held booking recovers from the vendor by
 * recording a clawback: what is released is the payout less the clawback,
 * with no transfer to reverse.
 */

interface PayoutReadiness {
  /** Rejected or suspended vendors are held; listed vendors are not. */
  approvalStatus: string;
  stripeAccountId: string;
  payoutsEnabled: boolean;
}

/** Whether a vendor's share must be kept back rather than paid now. */
export function mustHoldPayout(provider: PayoutReadiness, mode: PaymentMode): boolean {
  if (provider.approvalStatus !== "APPROVED" && provider.approvalStatus !== "PENDING") return true;
  return mode === "stripe" && (!provider.stripeAccountId || !provider.payoutsEnabled);
}

/** What is still owed on a held booking. */
export function heldAmountOf(booking: Parameters<typeof disputedAmountsOf>[0] & { clawbackMinor: number }): number {
  return Math.max(0, disputedAmountsOf(booking).payoutMinor - booking.clawbackMinor);
}

/** The total a vendor has waiting, for their dashboard. */
export async function heldPayoutSummary(providerId: string) {
  const rows = await prisma.booking.findMany({
    where: { providerId, payoutHeld: true },
    select: {
      totalInvoicePriceMinor: true,
      tipMinor: true,
      discountMinor: true,
      providerPayoutMinor: true,
      cancellationFeeMinor: true,
      cancellationFeePayoutMinor: true,
      clawbackMinor: true,
    },
  });
  return { count: rows.length, totalMinor: rows.reduce((sum, row) => sum + heldAmountOf(row), 0) };
}

/**
 * Pay out everything held for a vendor, if they can now be paid. Safe to call
 * any time: a vendor who isn't ready, or has nothing held, is left alone, and
 * each transfer's idempotency key means a retry never pays twice. A booking
 * under dispute waits for its ruling.
 */
export async function releaseHeldPayouts(
  providerId: string,
): Promise<{ released: number; totalMinor: number; failed: number }> {
  const gateway = paymentGateway();
  const provider = await prisma.provider.findUnique({
    where: { id: providerId },
    select: { approvalStatus: true, stripeAccountId: true, payoutsEnabled: true },
  });
  if (!provider || mustHoldPayout(provider, gateway.mode)) return { released: 0, totalMinor: 0, failed: 0 };

  const held = await prisma.booking.findMany({
    where: { providerId, payoutHeld: true, NOT: { settlementStatus: "DISPUTED" } },
    orderBy: { escrowReleasedAt: "asc" },
  });

  let released = 0;
  let totalMinor = 0;
  let failed = 0;
  for (const booking of held) {
    const amountMinor = heldAmountOf(booking);
    let transferId = "";
    // A gift voucher paid some or all of it: that part sits in GLAMNET's
    // balance with no charge behind it, so the payout goes from the balance,
    // as it would have at release (moveReleasedMoney in escrow.ts). Tied to
    // the card's charge instead, Stripe would refuse it every day for
    // exceeding the charge — or, with no card at all, it would be marked
    // paid without ever being sent.
    const voucherMinor = amountMinor > 0 ? await voucherAppliedToBooking(booking.id) : 0;
    const destinationAccountId = provider.stripeAccountId || `sim_acct_${providerId}`;
    if (amountMinor > 0 && (voucherMinor > 0 || booking.paymentIntentId)) {
      try {
        ({ transferId } =
          voucherMinor > 0
            ? await gateway.transferFromBalance({ bookingId: booking.id, destinationAccountId, amountMinor })
            : await gateway.transferHeldPayout({
                bookingId: booking.id,
                paymentIntentId: booking.paymentIntentId,
                destinationAccountId,
                amountMinor,
              }));
      } catch (error) {
        // One refused transfer mustn't hold up the rest; it stays held and is
        // retried by the daily job (retryHeldPayouts).
        if (error instanceof PaymentError) {
          console.error(`Held payout for booking ${booking.id} refused: ${error.message}`);
          failed += 1;
          continue;
        }
        throw error;
      }
    }
    const claimed = await prisma.booking.updateMany({
      where: { id: booking.id, payoutHeld: true },
      // A new transfer to pay out to the vendor's bank (vendor-payouts.ts).
      data: { payoutHeld: false, transferId, vendorPayoutSettledAt: null },
    });
    if (claimed.count === 0) continue;
    await prisma.bookingStatusEvent.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: booking.status,
        actor: "SYSTEM",
        note: amountMinor > 0 ? "Vendor verified; held payout transferred." : "Vendor verified; nothing left to pay after refunds.",
      },
    });
    released += 1;
    totalMinor += amountMinor;
  }
  // Tips added after the job wait on the same thing, and go out with these.
  await releaseHeldTips(providerId).catch((error) => console.error(`releaseHeldTips: vendor ${providerId}`, error));
  return { released, totalMinor, failed };
}

/**
 * The daily retry, run by the settlements cron. Picks up every verified
 * vendor who still has payouts held: one whose transfer Stripe refused, one
 * whose dispute has since been ruled, or one whose bank only started working
 * after a webhook we missed — so their Stripe status is re-read first.
 *
 * One vendor's or booking's failure never stops the rest; `failed` counts
 * bookings Stripe refused plus vendors that errored, and both are tried
 * again tomorrow.
 */
export async function retryHeldPayouts(): Promise<{
  vendors: number;
  released: number;
  totalMinor: number;
  failed: number;
}> {
  const gateway = paymentGateway();
  const vendors = await prisma.provider.findMany({
    where: {
      approvalStatus: { in: ["PENDING", "APPROVED"] },
      OR: [
        { bookings: { some: { payoutHeld: true, NOT: { settlementStatus: "DISPUTED" } } } },
        { bookings: { some: { reviewTipPaidAt: { not: null }, reviewTipTransferId: "", reviewTipMinor: { gt: 0 } } } },
      ],
    },
    select: { id: true, stripeAccountId: true, payoutsEnabled: true },
  });

  const totals = { vendors: vendors.length, released: 0, totalMinor: 0, failed: 0 };
  for (const vendor of vendors) {
    try {
      if (gateway.mode === "stripe" && vendor.stripeAccountId && !vendor.payoutsEnabled) {
        const enabled = await gateway.payoutsEnabled(vendor.stripeAccountId);
        if (!enabled) continue;
        await prisma.provider.update({ where: { id: vendor.id }, data: { payoutsEnabled: true } });
        await syncPortfolioCheck(vendor.id);
      }
      const result = await releaseHeldPayouts(vendor.id);
      totals.released += result.released;
      totals.totalMinor += result.totalMinor;
      totals.failed += result.failed;
    } catch (error) {
      totals.failed += 1;
      console.error(`retryHeldPayouts: vendor ${vendor.id}`, error);
    }
  }
  return totals;
}

/**
 * Forget a connected account Stripe doesn't recognise, so the vendor can start
 * again with a fresh one. Guarded on the stale id, so a fresh account claimed
 * meanwhile (a double-click) is never wiped.
 */
export async function forgetForeignAccount(providerId: string, staleAccountId: string) {
  console.warn(`Vendor ${providerId}: stored Stripe account ${staleAccountId} isn't on this platform; starting afresh.`);
  await prisma.provider.updateMany({
    where: { id: providerId, stripeAccountId: staleAccountId },
    data: { stripeAccountId: "", payoutsEnabled: false },
  });
  await syncPortfolioCheck(providerId);
}
