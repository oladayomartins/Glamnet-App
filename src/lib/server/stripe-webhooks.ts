import { prisma } from "./prisma";
import { releaseHeldPayouts } from "./held-payouts";
import { syncPortfolioCheck } from "./portfolio-check";
import { onHoldCancelled, securePayment } from "./payment-flow";
import { formatMoney } from "@/lib/domain/pricing";
import { confirmPromotion, expirePromotionCheckout } from "./promotions";
import { confirmTip } from "./tips";
import { payoutControlsOf } from "./payments";
import { ensurePayoutControls, recoverVendorShare } from "./vendor-payouts";

/**
 * What Stripe tells us, as it happens.
 *
 * Every handler is idempotent and checks the booking's current state before
 * acting, so an event that arrives twice, late, or after the browser already
 * reported the same thing changes nothing the second time. Each event id is
 * also recorded, and a repeat is skipped outright.
 */

interface StripeEvent {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}

type Handler = (object: Record<string, unknown>) => Promise<void>;

const str = (value: unknown) => (typeof value === "string" ? value : "");
const num = (value: unknown) => (typeof value === "number" ? value : 0);

/** The booking a charge belongs to: its own payment, or a tip added after the job. */
async function bookingOfPayment(paymentIntentId: string) {
  if (!paymentIntentId) return null;
  const booking = await prisma.booking.findFirst({ where: { paymentIntentId } });
  if (booking) return { booking, tip: false };
  const tipped = await prisma.booking.findFirst({ where: { reviewTipPaymentIntentId: paymentIntentId } });
  return tipped ? { booking: tipped, tip: true } : null;
}

const HANDLERS: Record<string, Handler> = {
  /**
   * A card hold succeeded. Normally the browser reports this first; this is
   * for the customer who closes the tab mid-way, or whose bank sent them off
   * to approve it.
   */
  "payment_intent.amount_capturable_updated": async (intent) => {
    const booking = await prisma.booking.findFirst({
      where: { paymentIntentId: str(intent.id), paymentStatus: { in: ["PENDING_AUTHORISATION", "AUTHORISATION_FAILED"] } },
    });
    if (booking) await securePayment(booking.id, { paymentStatus: "AUTHORISED" });
  },

  /**
   * A vendor paid for a promotion, or a customer paid a tip, in the page.
   * Normally the page reports it first; this covers a closed tab or a bank
   * that sent them off to approve.
   */
  "payment_intent.succeeded": async (intent) => {
    const metadata = intent.metadata as Record<string, unknown> | undefined;
    const promotionId = str(metadata?.promotionId);
    if (promotionId) await confirmPromotion(promotionId);
    // A tip added after the job, if the customer closed the tab mid-way.
    const tipBookingId = str(metadata?.tipBookingId);
    if (tipBookingId) await confirmTip(tipBookingId);
  },

  /** A card was saved for a far-off booking. */
  "setup_intent.succeeded": async (setup) => {
    const booking = await prisma.booking.findFirst({
      where: { setupIntentId: str(setup.id), paymentStatus: { in: ["PENDING_AUTHORISATION", "AUTHORISATION_FAILED"] } },
    });
    if (booking) {
      await securePayment(booking.id, { paymentStatus: "CARD_SAVED", paymentMethodId: str(setup.payment_method) });
    }
  },

  /**
   * A hold was cancelled. Ours are recorded when we make them; one Stripe
   * dropped on its own (after about seven days) on a booking still going
   * ahead means asking the customer for their card again.
   */
  "payment_intent.canceled": async (intent) => {
    if (str(intent.cancellation_reason) === "automatic") await onHoldCancelled(str(intent.id));
  },

  /** A vendor finished (or lost) their payout set-up in Stripe. */
  "account.updated": async (account) => {
    await prisma.provider.updateMany({
      where: { stripeAccountId: str(account.id) },
      data: { payoutsEnabled: account.payouts_enabled === true },
    });
    // Stripe has checked their ID and bank: that can complete the
    // Portfolio checked tier, and a vendor whose bank has just started
    // working is paid what was held for them.
    const vendors = await prisma.provider.findMany({ where: { stripeAccountId: str(account.id) }, select: { id: true } });
    for (const vendor of vendors) await syncPortfolioCheck(vendor.id);
    // Payout guardrails: put back manual payouts or bank debits if they were
    // changed, and only count the controls confirmed while Stripe says so.
    const controls = payoutControlsOf(account);
    for (const vendor of vendors) {
      if (!controls.manualPayouts || !controls.debitNegativeBalances) {
        await ensurePayoutControls(vendor.id);
      } else {
        await prisma.provider.update({
          where: { id: vendor.id },
          data: { payoutControlsAt: controls.lossesOnPlatform ? new Date() : null },
        });
      }
    }
    if (account.payouts_enabled === true) {
      for (const vendor of vendors) await releaseHeldPayouts(vendor.id);
    }
  },

  /**
   * A refund made in the Stripe dashboard rather than through a dispute
   * ruling. Recorded so the booking and the finance page agree with Stripe.
   */
  "charge.refunded": async (charge) => {
    const booking = await prisma.booking.findFirst({ where: { paymentIntentId: str(charge.payment_intent) } });
    const refunded = num(charge.amount_refunded);
    if (!booking || refunded <= booking.refundedMinor) return;
    // A refund GLAMNET made itself (an admin refund or a dispute ruling) is
    // claimed on the booking first and takes the vendor's share back there;
    // one made in the Stripe dashboard has to take it back here.
    const madeHere = booking.refundId !== "" || booking.status === "DISPUTED" || booking.settlementStatus === "DISPUTED";
    await prisma.booking.update({
      where: { id: booking.id },
      data: {
        refundedMinor: refunded,
        paymentStatus: charge.refunded === true ? "REFUNDED" : "PARTIALLY_REFUNDED",
        events: {
          create: {
            fromStatus: booking.status,
            toStatus: booking.status,
            actor: "STRIPE",
            note: `Refund of ${formatMoney(refunded - booking.refundedMinor)} recorded from Stripe.`,
          },
        },
      },
    });
    if (!madeHere) {
      await recoverVendorShare(booking.id, {
        lostMinor: refunded - booking.refundedMinor,
        // One reversal per refund, whatever the order the events arrive in.
        idempotencyKey: `refund-reversal-${booking.id}-${refunded}`,
        reason: `the client was refunded ${formatMoney(refunded - booking.refundedMinor)}.`,
      });
    }
  },

  /**
   * A card chargeback: the customer's bank is disputing the charge. This is
   * separate from a GLAMNET service dispute and is answered in Stripe, so the
   * team is alerted with the details.
   */
  "charge.dispute.created": async (dispute) => {
    const found = await bookingOfPayment(str(dispute.payment_intent));
    if (!found) return;
    const { booking } = found;
    const note = `Card chargeback opened${found.tip ? " on the tip" : ""}: ${formatMoney(num(dispute.amount))}, reason "${str(dispute.reason) || "unknown"}". Respond in the Stripe dashboard. Payouts on this booking are frozen until it closes.`;
    await prisma.$transaction([
      // Nothing more goes to the vendor's bank while the chargeback is open.
      prisma.booking.update({
        where: { id: booking.id },
        data: { payoutFrozen: true, payoutFrozenReason: "A card chargeback is open." },
      }),
      prisma.bookingStatusEvent.create({
        data: { bookingId: booking.id, fromStatus: booking.status, toStatus: booking.status, actor: "STRIPE", note },
      }),
      prisma.notification.create({
        data: {
          bookingId: booking.id,
          audience: "ADMIN",
          channel: "IN_APP",
          bookingType: booking.bookingType,
          title: "Card chargeback opened",
          body: note,
        },
      }),
    ]);
  },

  /**
   * A tip or a promotion paid on the hosted Checkout page both used before
   * they moved into the page. Normally the customer lands back on the page
   * first, which confirms it too; this covers a closed tab.
   */
  "checkout.session.completed": async (session) => {
    const metadata = session.metadata as Record<string, unknown> | undefined;
    const promotionId = str(metadata?.promotionId);
    if (promotionId) await confirmPromotion(promotionId);
    // A tip added after the job, if the customer closed the tab on Stripe's page.
    const tipBookingId = str(metadata?.tipBookingId);
    if (tipBookingId) await confirmTip(tipBookingId);
  },

  /** A promotion checkout ran out unpaid: its slot goes back on sale. */
  "checkout.session.expired": async (session) => {
    await expirePromotionCheckout(str(session.id));
  },

  /**
   * A chargeback closed. Lost (or accepted, which closes it as lost): the
   * money has gone back to the customer's bank, so the vendor's share is
   * taken back from them. Won: nothing is owed. Either way the freeze lifts,
   * and whatever is left is paid out as usual.
   */
  "charge.dispute.closed": async (dispute) => {
    const found = await bookingOfPayment(str(dispute.payment_intent));
    if (!found) return;
    const { booking } = found;
    const status = str(dispute.status) || "closed";
    await prisma.bookingStatusEvent.create({
      data: {
        bookingId: booking.id,
        fromStatus: booking.status,
        toStatus: booking.status,
        actor: "STRIPE",
        note: `Card chargeback closed: ${status}.`,
      },
    });
    if (status === "lost") {
      // Thrown if Stripe refuses, so the event is retried and the freeze stays.
      await recoverVendorShare(booking.id, {
        lostMinor: num(dispute.amount),
        idempotencyKey: `chargeback-reversal-${str(dispute.id)}`,
        reason: `a card chargeback${found.tip ? " on the tip" : ""} was lost.`,
        tip: found.tip,
      });
    }
    await prisma.booking.update({
      where: { id: booking.id },
      data: { payoutFrozen: false, payoutFrozenReason: "" },
    });
  },
};

/** The event types to subscribe the endpoint to in the Stripe dashboard. */
export const WEBHOOK_EVENT_TYPES = Object.keys(HANDLERS);

/** Handle one verified event. Returns false for a repeat or an unhandled type. */
export async function handleStripeEvent(event: StripeEvent): Promise<boolean> {
  const handler = HANDLERS[event.type];
  if (!handler) return false;
  if (await prisma.stripeEvent.findUnique({ where: { id: event.id } })) return false;

  // Handled first, recorded after: if handling fails, Stripe retries and the
  // retry isn't mistaken for a repeat. Handlers are idempotent, so a retry of
  // one that half-succeeded is safe.
  await handler(event.data.object);
  await prisma.stripeEvent
    .create({ data: { id: event.id, type: event.type } })
    .catch(() => undefined);
  return true;
}
