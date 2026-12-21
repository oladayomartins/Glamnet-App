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
 * Split an amount the customer owes between their card and their gift
 * voucher: the card first, then the voucher, never more than the two hold
 * between them. Whatever of the voucher isn't needed goes back on it.
 *
 * Card first because the voucher is the customer's own stored value: a fee
 * the card can pay should not eat into a voucher they can spend elsewhere.
 */
export function splitCardFirst(input: {
  amountMinor: number;
  /** What the card is (or would be) held for. */
  cardMinor: number;
  /** What the voucher paid towards the booking. */
  voucherMinor: number;
}): { fromCardMinor: number; fromVoucherMinor: number; voucherReturnedMinor: number } {
  const card = Math.max(0, Math.round(input.cardMinor));
  const voucher = Math.max(0, Math.round(input.voucherMinor));
  const amount = Math.max(0, Math.min(Math.round(input.amountMinor), card + voucher));
  const fromCardMinor = Math.min(amount, card);
  const fromVoucherMinor = amount - fromCardMinor;
  return { fromCardMinor, fromVoucherMinor, voucherReturnedMinor: voucher - fromVoucherMinor };
}

/**
 * How much of a refund is taken back from the vendor: the same share of
 * their payout as the share of the charge refunded, so refunding half the
 * charge takes back half the payout and GLAMNET refunds its own cut. Rounded
 * to the penny; never more than the payout, and nothing on a zero charge.
 */
export function vendorShareOfRefund(input: {
  refundMinor: number;
  /** The whole amount paid. */
  chargeMinor: number;
  /** What the vendor was paid out of it. */
  payoutMinor: number;
}): number {
  const charge = Math.max(0, input.chargeMinor);
  const payout = Math.max(0, input.payoutMinor);
  const refund = Math.min(Math.max(0, input.refundMinor), charge);
  if (charge === 0 || payout === 0) return 0;
  return Math.min(payout, Math.round((refund * payout) / charge));
}

/**
 * How much of a refund goes back on the gift voucher rather than the card:
 * the voucher's share of what was paid, so a half refund gives back half of
 * each. Rounded to the penny, and never more than either side holds.
 */
export function voucherShareOfRefund(input: {
  refundMinor: number;
  /** The whole amount paid, card and voucher together. */
  chargeMinor: number;
  /** The part of chargeMinor the voucher paid. */
  voucherMinor: number;
}): number {
  const charge = Math.max(0, input.chargeMinor);
  const voucher = Math.min(Math.max(0, input.voucherMinor), charge);
  const refund = Math.min(Math.max(0, input.refundMinor), charge);
  if (charge === 0 || voucher === 0) return 0;
  const proportional = Math.round((refund * voucher) / charge);
  // The card can't give back more than it paid, so any rounding spill lands
  // on the voucher; and the voucher can't give back more than it paid either.
  return Math.min(voucher, Math.max(refund - (charge - voucher), proportional));
}

/**
 * What a dispute is about: the whole booking, or — on a booking that was
 * cancelled late or missed — just the fee that was taken for it.
 *
 * `voucherMinor` is what a gift voucher still pays towards it (see
 * voucherAppliedToBooking): after a fee, that is the fee's voucher part. The
 * charge is always the whole amount, card and voucher together; `cardMinor`
 * and `voucherMinor` say how it was paid.
 */
export function disputedAmountsOf(
  booking: {
    totalInvoicePriceMinor: number;
    tipMinor: number;
    discountMinor: number;
    providerPayoutMinor: number;
    cancellationFeeMinor: number;
    cancellationFeePayoutMinor: number;
  },
  voucherMinor = 0,
): { chargeMinor: number; payoutMinor: number; feeOnly: boolean; cardMinor: number; voucherMinor: number } {
  const feeOnly = booking.cancellationFeeMinor > 0;
  const chargeMinor = feeOnly ? booking.cancellationFeeMinor : chargeMinorOf(booking);
  const payoutMinor = feeOnly ? booking.cancellationFeePayoutMinor : booking.providerPayoutMinor;
  const voucher = Math.min(Math.max(0, voucherMinor), chargeMinor);
  return { chargeMinor, payoutMinor, feeOnly, cardMinor: chargeMinor - voucher, voucherMinor: voucher };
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
  /** The part of the refund that goes back to the card. */
  cardRefundMinor: number;
  /** The part of the refund that goes back on the gift voucher. */
  voucherRefundMinor: number;
  /** What the voucher still pays towards the booking afterwards. */
  voucherKeptMinor: number;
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
  /** The whole amount paid: card and voucher together. */
  chargeMinor: number;
  payoutMinor: number;
  /** The part of chargeMinor a gift voucher paid. */
  voucherMinor?: number;
  ruling: DisputeRuling;
}): DisputePlan {
  const { stage, chargeMinor, payoutMinor } = input;
  const voucherMinor = Math.min(Math.max(0, input.voucherMinor ?? 0), chargeMinor);
  const cardMinor = chargeMinor - voucherMinor;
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

  // A refund goes back the way it was paid, in proportion: so much to the
  // card, so much back on the gift voucher.
  const voucherRefundMinor = voucherShareOfRefund({ refundMinor, chargeMinor, voucherMinor });
  const cardRefundMinor = refundMinor - voucherRefundMinor;
  const voucherKeptMinor = voucherMinor - voucherRefundMinor;

  const vendorPayMinor = payoutMinor - clawbackMinor;
  // Before release only the card is held, so only the card's part is
  // captured; the voucher's part is already in GLAMNET's balance.
  const captureMinor = stage === "HELD" ? cardMinor - cardRefundMinor : 0;
  // The vendor can't be paid more than the customer ends up paying, card and
  // voucher together.
  if (stage === "HELD" && vendorPayMinor > captureMinor + voucherKeptMinor) {
    throw new DisputeRulingError(
      "The vendor would be paid more than the customer is charged. Recover more from the vendor, or refund less.",
    );
  }

  const fullyRefunded = refundMinor === chargeMinor && chargeMinor > 0;
  const paymentStatus =
    stage === "HELD"
      ? captureMinor === 0 && voucherKeptMinor === 0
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
    cardRefundMinor,
    voucherRefundMinor,
    voucherKeptMinor,
    vendorPayMinor,
    platformCostMinor: Math.max(0, refundMinor - clawbackMinor),
    paymentStatus,
    bookingStatus: fullyRefunded && vendorPayMinor === 0 ? "CANCELLED" : "PAYMENT_RELEASED",
  };
}
