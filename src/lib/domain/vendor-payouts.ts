/**
 * When a vendor's money may leave their Stripe balance for their bank.
 *
 * GLAMNET is responsible for a vendor balance that goes negative, so money
 * stays where Stripe can take it back until a refund is unlikely. Every
 * vendor account is on manual payouts; GLAMNET pays out booking by booking,
 * once these checks pass (lib/server/vendor-payouts.ts runs them).
 */

/** Days after a booking completes before its money goes to the vendor's bank. */
export const PAYOUT_WAIT_DAYS = 7;

/**
 * Stripe can't hold UK funds in a connected balance for more than 90 days.
 * GLAMNET is alerted at 75, while there is still time to act.
 */
export const HELD_FUNDS_ALERT_DAYS = 75;

/**
 * A share of each payout kept back for a vendor's first days on GLAMNET.
 * Off for now (0%): set the percentage to turn it on.
 */
export const NEW_VENDOR_HOLDBACK_PERCENT = 0;
export const NEW_VENDOR_HOLDBACK_DAYS = 60;

const DAY_MS = 24 * 60 * 60_000;

/** Settlement states in which nothing is still open on the booking. */
const SETTLED = new Set(["CLOSED_UNCONTESTABLE", "RESOLVED"]);

/**
 * When the payout wait starts: the last time money on the booking was
 * settled — the release, the end of a fee's dispute window, a dispute
 * ruling, or a tip added after the job. Null while none of those happened.
 */
export function payoutClockStart(booking: {
  escrowReleasedAt: Date | null;
  disputeWindowClosesAt: Date | null;
  disputeResolvedAt: Date | null;
  reviewTipPaidAt: Date | null;
}): Date | null {
  const times = [booking.escrowReleasedAt, booking.disputeWindowClosesAt, booking.disputeResolvedAt, booking.reviewTipPaidAt]
    .filter((at): at is Date => at instanceof Date)
    .map((at) => at.getTime());
  return times.length > 0 ? new Date(Math.max(...times)) : null;
}

/** When the booking's money may be paid out, or null if not yet known. */
export function payoutDueAt(booking: Parameters<typeof payoutClockStart>[0]): Date | null {
  const start = payoutClockStart(booking);
  return start ? new Date(start.getTime() + PAYOUT_WAIT_DAYS * DAY_MS) : null;
}

/** Whether the booking's money has waited long enough to need an alert. */
export function heldTooLong(booking: Parameters<typeof payoutClockStart>[0], now: Date): boolean {
  const start = payoutClockStart(booking);
  return start !== null && now.getTime() - start.getTime() >= HELD_FUNDS_ALERT_DAYS * DAY_MS;
}

/** What is kept back from a payout for a vendor still in their first days. */
export function holdbackMinor(amountMinor: number, vendorSince: Date, now: Date): number {
  if (NEW_VENDOR_HOLDBACK_PERCENT <= 0) return 0;
  if (now.getTime() - vendorSince.getTime() >= NEW_VENDOR_HOLDBACK_DAYS * DAY_MS) return 0;
  return Math.round((amountMinor * NEW_VENDOR_HOLDBACK_PERCENT) / 100);
}

export interface PayoutCheckInput {
  booking: {
    status: string;
    settlementStatus: string;
    refundId: string;
    payoutFrozen: boolean;
    payoutFrozenReason: string;
    escrowReleasedAt: Date | null;
    disputeWindowClosesAt: Date | null;
    disputeResolvedAt: Date | null;
    reviewTipPaidAt: Date | null;
  };
  /** What this payout would pay: the booking's transfers less what is already paid out. */
  amountMinor: number;
  holdbackMinor: number;
  vendor: {
    availableMinor: number;
    pendingMinor: number;
    payoutsEnabled: boolean;
    underReview: boolean;
    paysToCard: boolean;
    /** Manual payouts, bank debits and losses on GLAMNET, confirmed by Stripe. */
    controlsConfirmed: boolean;
  };
  now: Date;
}

/**
 * Guardrail 4: the checks run immediately before every payout. Returns why
 * the payout must wait, or null when it may go. A staff override skips
 * these; nothing skips "already paid", which the caller enforces by paying
 * only what isn't.
 */
export function payoutBlocker(input: PayoutCheckInput): string | null {
  const { booking, vendor } = input;

  // 1. Complete, and the refund window has closed.
  if (booking.status === "DISPUTED" || !SETTLED.has(booking.settlementStatus)) {
    return "The booking isn't settled yet.";
  }
  const due = payoutDueAt(booking);
  if (!due || input.now.getTime() < due.getTime()) {
    return `The ${PAYOUT_WAIT_DAYS}-day refund window hasn't closed yet.`;
  }

  // 2. No open chargeback, and no refund under way.
  if (booking.payoutFrozen) return booking.payoutFrozenReason || "Payouts on this booking are frozen.";
  if (booking.refundId === "pending") return "A refund on this booking is being made.";

  // 4 (before 3, which only means something on a healthy account).
  if (!vendor.controlsConfirmed) {
    return "Stripe hasn't confirmed manual payouts, bank debits and GLAMNET's loss cover on the vendor's account.";
  }
  if (!vendor.payoutsEnabled) return "The vendor's bank can't receive payouts yet.";
  if (vendor.underReview) return "Stripe has restricted the vendor's account.";
  if (vendor.paysToCard) return "The vendor's payouts go to a debit card; they need to add a bank account.";
  if (vendor.availableMinor < 0 || vendor.pendingMinor < 0) return "The vendor's Stripe balance is negative.";

  // 3. The available balance covers the payout and any holdback.
  if (vendor.availableMinor < input.amountMinor + input.holdbackMinor) {
    return "The vendor's available Stripe balance doesn't cover this payout yet.";
  }
  return null;
}
