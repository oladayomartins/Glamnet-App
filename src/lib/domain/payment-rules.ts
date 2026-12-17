/**
 * When a card is held, and how a dispute ruling turns into money movements.
 *
 * Pure: no database, no gateway. The payment flow and the admin dispute
 * screen both use these, so what the admin previews is what is carried out.
 */

const DAY_MS = 24 * 60 * 60 * 1_000;

/**
 * How close to the appointment a hold is placed.
 *
 * Stripe cancels an uncaptured card authorisation after about seven days. A
 * hold placed five days out leaves two days for the appointment to run late
 * and the PIN to be entered before it lapses.
 */
export const HOLD_LEAD_DAYS = 5;

/**
 * A booking whose card still isn't held this close to the appointment is
 * cancelled, so the vendor isn't left travelling to an unpaid job.
 */
export const UNSECURED_CANCEL_HOURS = 24;

/** Whether checkout should save the card for later rather than hold it now. */
export function needsSavedCard(appointmentStartAt: Date, now = new Date()): boolean {
  return appointmentStartAt.getTime() - now.getTime() > HOLD_LEAD_DAYS * DAY_MS;
}

/**
 * How far ahead a Klarna hold can be placed at checkout.
 *
 * Stripe lets a Klarna authorisation stand for 28 days. Holding no more than
 * 25 days out leaves three days for the appointment to run late and the PIN
 * to be entered before it lapses — a day more slack than a card hold gets.
 */
export const KLARNA_LEAD_DAYS = 25;

export type HoldMethod = "card" | "klarna";

/**
 * Whether a booking too far off for a card hold can be held with Klarna now,
 * instead of saving a card. Bookings this close are held at checkout anyway,
 * where Klarna is already offered next to cards.
 */
export function klarnaHoldAvailable(appointmentStartAt: Date, now = new Date()): boolean {
  return (
    needsSavedCard(appointmentStartAt, now) &&
    appointmentStartAt.getTime() - now.getTime() <= KLARNA_LEAD_DAYS * DAY_MS
  );
}

/** How many days after it is placed a hold still covers the appointment. */
export function holdCoverDays(method: string): number {
  return method === "klarna" ? KLARNA_LEAD_DAYS : HOLD_LEAD_DAYS;
}

/** Whether a saved card is now due its hold. */
export function holdIsDue(appointmentStartAt: Date, now = new Date()): boolean {
  return !needsSavedCard(appointmentStartAt, now);
}

/**
 * What the customer's card is held for: the invoice, plus tip, less any promo
 * and less whatever a gift voucher covered.
 *
 * The voucher is passed in rather than read off the booking: it lives in
 * VoucherRedemption, not on Booking, so that redeeming one needs no DDL on
 * the busiest table in the database. Callers that have no voucher to account
 * for leave it out and get exactly what they got before.
 *
 * Clamped at zero: a voucher can cover a booking in full, and a negative hold
 * is not a refund.
 */
export function chargeMinorOf(booking: {
  totalInvoicePriceMinor: number;
  tipMinor: number;
  discountMinor: number;
  voucherMinor?: number;
}): number {
  return Math.max(
    0,
    booking.totalInvoicePriceMinor +
      booking.tipMinor -
      booking.discountMinor -
      (booking.voucherMinor ?? 0),
  );
}

/**
 * What a dispute is about: the whole booking, or — on a booking that was
 * cancelled late or missed — just the fee that was taken for it.
 */
export function disputedAmountsOf(booking: {
  totalInvoicePriceMinor: number;
  tipMinor: number;
  discountMinor: number;
  providerPayoutMinor: number;
  cancellationFeeMinor: number;
  cancellationFeePayoutMinor: number;
}): { chargeMinor: number; payoutMinor: number; feeOnly: boolean } {
  if (booking.cancellationFeeMinor > 0) {
    return { chargeMinor: booking.cancellationFeeMinor, payoutMinor: booking.cancellationFeePayoutMinor, feeOnly: true };
  }
  return { chargeMinor: chargeMinorOf(booking), payoutMinor: booking.providerPayoutMinor, feeOnly: false };
}

/**
 * Where the money is when a dispute is ruled on.
 *
 * HELD: the hold is still uncaptured (the customer disputed before giving
 * the PIN). RELEASED: captured and paid out. NONE: no card money at all.
 */
export type DisputeStage = "HELD" | "RELEASED" | "NONE";

export function disputeStageOf(paymentStatus: string): DisputeStage {
  if (paymentStatus === "AUTHORISED" || paymentStatus === "CARD_SAVED") return "HELD";
  if (paymentStatus === "ESCROW_RELEASED") return "RELEASED";
  return "NONE";
}

export interface DisputeRuling {
  /** Back to (or never taken from) the customer. */
  refundMinor: number;
  /** Not paid to, or taken back from, the vendor. */
  clawbackMinor: number;
}

export interface DisputePlan extends DisputeRuling {
  stage: DisputeStage;
  /** HELD only: what is captured from the hold (0 = release it entirely). */
  captureMinor: number;
  /** What the vendor ends up with. */
  vendorPayMinor: number;
  /** What GLAMNET absorbs: refunded to the customer but not recovered. */
  platformCostMinor: number;
  paymentStatus: string;
  /** Where the booking ends up. */
  bookingStatus: "PAYMENT_RELEASED" | "CANCELLED";
}

export class DisputeRulingError extends Error {}

/**
 * Turn an admin's ruling into the exact movements to make, or say why it
 * can't be done. Amounts are whole pence.
 */
export function planDisputeRuling(input: {
  stage: DisputeStage;
  chargeMinor: number;
  payoutMinor: number;
  ruling: DisputeRuling;
}): DisputePlan {
  const { stage, chargeMinor, payoutMinor } = input;
  const refundMinor = Math.round(input.ruling.refundMinor);
  const clawbackMinor = Math.round(input.ruling.clawbackMinor);

  if (refundMinor < 0 || clawbackMinor < 0) {
    throw new DisputeRulingError("Amounts can't be negative.");
  }
  if (refundMinor > chargeMinor) {
    throw new DisputeRulingError("The refund can't be more than the customer paid.");
  }
  if (clawbackMinor > payoutMinor) {
    throw new DisputeRulingError("You can't recover more than the vendor was paid.");
  }
  if (stage === "NONE" && (refundMinor > 0 || clawbackMinor > 0)) {
    throw new DisputeRulingError("There's no card payment on this booking to refund.");
  }

  const vendorPayMinor = payoutMinor - clawbackMinor;
  const captureMinor = stage === "HELD" ? chargeMinor - refundMinor : 0;
  // Before release the vendor is paid out of what is captured, so they can't
  // be paid more than the customer is charged.
  if (stage === "HELD" && vendorPayMinor > captureMinor) {
    throw new DisputeRulingError(
      "The vendor would be paid more than the customer is charged. Recover more from the vendor, or refund less.",
    );
  }

  const fullyRefunded = refundMinor === chargeMinor && chargeMinor > 0;
  const paymentStatus =
    stage === "HELD"
      ? captureMinor === 0
        ? "VOIDED"
        : "ESCROW_RELEASED"
      : stage === "RELEASED"
        ? fullyRefunded
          ? "REFUNDED"
          : refundMinor > 0
            ? "PARTIALLY_REFUNDED"
            : "ESCROW_RELEASED"
        : "NONE";

  return {
    stage,
    refundMinor,
    clawbackMinor,
    captureMinor,
    vendorPayMinor,
    platformCostMinor: Math.max(0, refundMinor - clawbackMinor),
    paymentStatus,
    bookingStatus: fullyRefunded && vendorPayMinor === 0 ? "CANCELLED" : "PAYMENT_RELEASED",
  };
}
