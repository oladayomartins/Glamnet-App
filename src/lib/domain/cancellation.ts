import { applyBps } from "./pricing";
import { DEFAULT_FEE_RATES, type FeeRates } from "./fee-rates";
import { chargeMinorOf, splitCardFirst } from "./payment-rules";

/**
 * The cancellation policy: when a customer can cancel for free, what a late
 * cancellation or a missed appointment costs, and how that fee is split.
 *
 * Pure: no database, no gateway. The booking page previews exactly what the
 * cancel endpoint will charge, because both call quoteCustomerCancellation.
 *
 * Why these numbers. The GLAMNET policy (§5) gives free cancellation up to
 * 24 hours before, and lets a late cancellation or a no-show forfeit up to
 * 50% of the booking. Under the Consumer Rights Act a cancellation charge has
 * to be a fair estimate of what the business actually loses, not a penalty:
 * a late cancellation costs half the service price (the vendor hasn't
 * travelled), and a missed appointment half the service price and half the
 * travel fee — half the whole booking. The booking fee and any tip are never
 * part of a fee.
 */

const HOUR_MS = 60 * 60 * 1_000;
const MINUTE_MS = 60 * 1_000;

/** Free cancellation up to this long before the appointment. */
export const FREE_CANCELLATION_HOURS = 24;

/**
 * A late cancellation costs this share of the service price, and a missed
 * appointment this share plus travel — by default. The shares in force are an
 * admin setting (fee-rates.ts), and each booking keeps the ones it was made
 * under, so a fee is always the one the client was told at checkout.
 */
export const LATE_CANCELLATION_FEE_BPS = DEFAULT_FEE_RATES.lateCancellationFeeBps;
export const NO_SHOW_FEE_BPS = DEFAULT_FEE_RATES.noShowFeeBps;

/**
 * A change of mind straight after booking is free, even for an appointment
 * less than a day away: the vendor has barely had time to plan around it.
 * Ends early if the vendor has already set off.
 */
export const BOOKING_GRACE_MINUTES = 15;

/** How long a vendor waits past the start time before calling a no-show. */
export const NO_SHOW_WAIT_MINUTES = 15;

/** Nobody has committed to the booking yet, so leaving costs nothing. */
const UNCOMMITTED = ["REQUESTED", "BROADCAST"];

/** A vendor is booked but has not set off. */
const BOOKED = ["ACCEPTED", "CONFIRMED", "ADDRESS_UNLOCKED"];

/** Statuses from which a vendor may cancel a home-service job (free for the customer). */
export const PROVIDER_CANCELLABLE = ["ACCEPTED", "CONFIRMED", "ADDRESS_UNLOCKED", "PROVIDER_EN_ROUTE"];

/**
 * Whether the vendor may cancel this job now. Only home service: when the
 * client comes to the vendor, calling it off goes through the GLAMNET team,
 * who can still cancel it. On top of the statuses above, a
 * mobile vendor who has arrived at a client's home may still refuse to go
 * ahead if the home isn't safe or suitable for the treatment (policy §2.3,
 * the safety opt-out). As with any vendor cancellation, the client is
 * refunded in full.
 */
export function providerMayCancel(booking: { status: string; serviceLocation: string }): boolean {
  if (booking.serviceLocation !== "CUSTOMER_ADDRESS") return false;
  return PROVIDER_CANCELLABLE.includes(booking.status) || booking.status === "ARRIVED";
}

export interface FeeBooking {
  appointmentStartAt: Date;
  bookingCreatedAt: Date;
  status: string;
  serviceLocation: string;
  subtotalMinor: number;
  emergencySurchargeMinor: number;
  otherSurchargesMinor: number;
  travelFeeMinor: number;
  totalInvoicePriceMinor: number;
  tipMinor: number;
  discountMinor: number;
  /** Whether the card is in place; without it there is nothing to charge a fee to. */
  paymentStatus?: string;
  /**
   * What a gift voucher paid towards the booking (voucherAppliedToBooking).
   * The card is held for the rest, so a fee can be taken from the two
   * together: the card first, then the voucher. See feeFunding.
   */
  voucherMinor?: number;
}

/** The card was never secured: no hold, no saved card. */
const UNSECURED_PAYMENT = ["NOT_STARTED", "PENDING_AUTHORISATION", "AUTHORISATION_FAILED"];

/** When free cancellation ends. */
export function freeCancellationEndsAt(appointmentStartAt: Date): Date {
  return new Date(appointmentStartAt.getTime() - FREE_CANCELLATION_HOURS * HOUR_MS);
}

/** When the after-booking grace period ends. */
export function graceEndsAt(bookingCreatedAt: Date): Date {
  return new Date(bookingCreatedAt.getTime() + BOOKING_GRACE_MINUTES * MINUTE_MS);
}

/** The work itself: services, add-ons and surcharges. Not travel, not the trust fee. */
export function serviceValueMinor(booking: Pick<FeeBooking, "subtotalMinor" | "emergencySurchargeMinor" | "otherSurchargesMinor">) {
  return booking.subtotalMinor + booking.emergencySurchargeMinor + booking.otherSurchargesMinor;
}

/** What the card is held for once any gift voucher is taken off. */
function cardHoldMinor(booking: FeeBooking): number {
  return chargeMinorOf({ ...booking, voucherMinor: booking.voucherMinor ?? 0 });
}

/**
 * Never more than the booking actually has behind it: the card hold plus
 * whatever a gift voucher paid. Capping at the hold alone would let a
 * voucher-funded booking escape its fee; capping at the invoice alone would
 * ask the card for money the voucher holds.
 */
function capped(booking: FeeBooking, feeMinor: number): number {
  const behindIt = cardHoldMinor(booking) + Math.max(0, booking.voucherMinor ?? 0);
  return Math.max(0, Math.min(feeMinor, behindIt));
}

/**
 * Where a fee comes from: the card hold first, then the voucher; and what of
 * the voucher goes back on it.
 *
 * £100 booking, £60 voucher, £40 on the card: a £48 fee is £40 from the card
 * and £8 from the voucher, with £52 back on it. A £30 fee is all card, and
 * the whole £60 goes back.
 */
export function feeFunding(booking: FeeBooking, feeMinor: number) {
  return splitCardFirst({
    amountMinor: capped(booking, feeMinor),
    cardMinor: cardHoldMinor(booking),
    voucherMinor: booking.voucherMinor ?? 0,
  });
}

/** Travel counted in a fee: only for a home visit. */
function travelMinor(booking: FeeBooking): number {
  return booking.serviceLocation === "CUSTOMER_ADDRESS" ? booking.travelFeeMinor : 0;
}

export function lateCancellationFeeMinor(booking: FeeBooking, rates: FeeRates = DEFAULT_FEE_RATES): number {
  return capped(booking, applyBps(serviceValueMinor(booking), rates.lateCancellationFeeBps));
}

/** A missed appointment: the share of the whole booking, service and travel alike. */
export function noShowFeeMinor(booking: FeeBooking, rates: FeeRates = DEFAULT_FEE_RATES): number {
  return capped(
    booking,
    applyBps(serviceValueMinor(booking), rates.noShowFeeBps) + applyBps(travelMinor(booking), rates.noShowFeeBps),
  );
}

export type CancellationKind = "FREE" | "LATE" | "MISSED";

export type CancellationQuote =
  | {
      allowed: true;
      kind: CancellationKind;
      feeMinor: number;
      /** Free cancellation ends (null once a vendor isn't yet involved). */
      freeUntil: Date | null;
      /** One line for the customer, saying what cancelling now costs and why. */
      explanation: string;
    }
  | { allowed: false; explanation: string };

/**
 * What it costs the customer to cancel right now.
 *
 *   no vendor yet, or no card in place  → free
 *   more than 24h before, or within 15
 *   minutes of booking                   → free
 *   inside 24h                           → the late-cancellation share
 *   vendor on the way, or start time
 *   passed                               → as a missed appointment
 *   vendor at the door or later          → not in the app; contact support
 */
export function quoteCustomerCancellation(
  booking: FeeBooking,
  now = new Date(),
  rates: FeeRates = DEFAULT_FEE_RATES,
): CancellationQuote {
  if (UNCOMMITTED.includes(booking.status)) {
    return { allowed: true, kind: "FREE", feeMinor: 0, freeUntil: null, explanation: "No vendor has taken this on yet, so cancelling is free." };
  }
  // A booking whose card never went through has no hold to take a fee from,
  // and quoting one (with "the rest of the hold is released") was untrue.
  if (booking.paymentStatus && UNSECURED_PAYMENT.includes(booking.paymentStatus)) {
    return {
      allowed: true,
      kind: "FREE",
      feeMinor: 0,
      freeUntil: null,
      explanation: "Your card hasn't been added, so nothing is held and cancelling is free.",
    };
  }

  const freeUntil = freeCancellationEndsAt(booking.appointmentStartAt);
  const started = now.getTime() >= booking.appointmentStartAt.getTime();

  if (booking.status === "PROVIDER_EN_ROUTE" || (BOOKED.includes(booking.status) && started)) {
    return {
      allowed: true,
      kind: "MISSED",
      feeMinor: noShowFeeMinor(booking, rates),
      freeUntil,
      explanation:
        booking.status === "PROVIDER_EN_ROUTE"
          ? "Your vendor is already on the way, so cancelling now is charged as a missed appointment."
          : "Your appointment time has passed, so cancelling now is charged as a missed appointment.",
    };
  }

  if (!BOOKED.includes(booking.status)) {
    return {
      allowed: false,
      explanation:
        booking.status === "ARRIVED" || booking.status === "IN_PROGRESS"
          ? "Your appointment has started. If something is wrong, contact us and we'll help."
          : "This booking can no longer be cancelled.",
    };
  }

  const graceEnd = graceEndsAt(booking.bookingCreatedAt);
  if (now.getTime() < freeUntil.getTime() || now.getTime() < graceEnd.getTime()) {
    return {
      allowed: true,
      kind: "FREE",
      feeMinor: 0,
      // Whichever free window is still open the longest. A short-notice
      // booking is free only through the grace period: the 24-hour cut-off
      // passed before it was made, and showing that as "Free until" named a
      // time already gone.
      freeUntil: graceEnd.getTime() > freeUntil.getTime() ? graceEnd : freeUntil,
      explanation: "Cancelling now is free, and the hold on your card is released in full.",
    };
  }

  return {
    allowed: true,
    kind: "LATE",
    feeMinor: lateCancellationFeeMinor(booking, rates),
    freeUntil,
    explanation: `It's less than ${FREE_CANCELLATION_HOURS} hours to your appointment, so cancelling now costs ${
      rates.lateCancellationFeeBps === 5_000 ? "half" : `${rates.lateCancellationFeeBps / 100}% of`
    } the service price.`,
  };
}

/**
 * Whether the vendor may mark the customer as a no-show.
 *
 * At a home visit the vendor must have marked themselves arrived; at their
 * own workspace, the client must not have been checked in. Either way they
 * wait fifteen minutes past the later of the start time and their own
 * arrival, so a vendor who turns up late can't call a no-show on arrival.
 */
export function noShowAllowedFrom(
  booking: Pick<FeeBooking, "status" | "serviceLocation" | "appointmentStartAt">,
  arrivedAt: Date | null,
): Date | null {
  const expected = booking.serviceLocation === "VENDOR_PREMISES" ? "CONFIRMED" : "ARRIVED";
  if (booking.status !== expected) return null;
  const from = Math.max(booking.appointmentStartAt.getTime(), arrivedAt?.getTime() ?? 0);
  return new Date(from + NO_SHOW_WAIT_MINUTES * MINUTE_MS);
}

/**
 * The vendor's share of a fee, split the same way as a completed booking:
 * commission on the service part, travel passed on, and the 2% payment
 * processing allocation (and any fixed part) on the whole fee.
 */
export function vendorShareOfFeeMinor(input: {
  feeMinor: number;
  /** Travel included in the fee (a no-show at a home visit). */
  travelInFeeMinor: number;
  commissionBps: number;
  firstDiscoveryBooking: boolean;
  /** The card fee in the booking's rates (default 2%). */
  cardFeeBps?: number;
  /** Its fixed part, per charge. Pence (default none). */
  cardFeeFixedMinor?: number;
}): number {
  const travel = Math.min(input.travelInFeeMinor, input.feeMinor);
  const commission = applyBps(input.feeMinor - travel, input.commissionBps);
  const processing =
    applyBps(input.feeMinor, input.cardFeeBps ?? DEFAULT_FEE_RATES.cardFeeBps) +
    Math.max(0, input.cardFeeFixedMinor ?? 0);
  return Math.max(0, input.feeMinor - commission - processing);
}

/** Travel included in a missed-appointment fee, for the split above. */
export function travelInNoShowFeeMinor(booking: FeeBooking, rates: FeeRates = DEFAULT_FEE_RATES): number {
  return Math.min(applyBps(travelMinor(booking), rates.noShowFeeBps), noShowFeeMinor(booking, rates));
}

/** "half the booking", "30% of the booking", "the full booking". */
export function noShowFeeWords(noShowFeeBps: number): string {
  if (noShowFeeBps >= 10_000) return "the full booking";
  if (noShowFeeBps === 5_000) return "half the booking";
  return `${noShowFeeBps / 100}% of the booking`;
}

/** The policy in one sentence, for checkout and emails. */
export function policySummary(rates: FeeRates = DEFAULT_FEE_RATES): string {
  const missed = `a missed appointment costs ${noShowFeeWords(rates.noShowFeeBps)} (services and any travel fee)`;
  return `Free cancellation up to ${FREE_CANCELLATION_HOURS} hours before your appointment. After that, cancelling costs ${rates.lateCancellationFeeBps / 100}% of the service price, and ${missed}.`;
}
