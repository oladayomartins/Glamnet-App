/**
 * Gift vouchers: stored value bought now and spent later.
 *
 * A voucher is not a promo code. A promo is funded by GLAMNET and clamped to
 * GLAMNET's own share of a booking (see settlement.ts), so the vendor's payout
 * never moves. A voucher is money the customer has already paid: it reduces
 * what their card is charged, and the vendor is still owed in full.
 *
 * This module is the part that holds no money and talks to nothing — codes,
 * amounts, expiry and the rules a purchase has to satisfy — so it can be
 * tested exactly.
 */

/** The amounts offered as buttons. Any amount in range is still accepted. */
export const VOUCHER_PRESETS_MINOR = [2_500, 5_000, 7_500, 10_000, 15_000, 20_000] as const;

/** Below this a voucher buys nothing on the catalogue; above it, ask us. */
export const VOUCHER_MIN_MINOR = 1_000;
export const VOUCHER_MAX_MINOR = 50_000;

/**
 * How long a voucher lasts.
 *
 * Two years rather than the twelve months most of the industry uses. An expiry
 * is money taken for nothing, and this is a marketplace that tells clients a
 * vendor is new rather than flattering the number — the same standard should
 * apply when the money is ours to keep.
 */
export const VOUCHER_VALID_MONTHS = 24;

/**
 * The alphabet a code is drawn from: no O/0, I/1/L, U/V, or S/5, so a code
 * read off a phone screen or a printed card cannot be mistyped into another
 * valid code. 27 symbols over 8 places is about 2.8e11 codes.
 *
 * No L, so a code body can never spell "GLAM" — which is why stripping the
 * prefix below cannot eat the start of a code someone typed without it.
 */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRTWXYZ2346789";
const CODE_LENGTH = 8;
const CODE_PREFIX = "GLAM";

export const VOUCHER_CODE_PATTERN = /^GLAM-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

/**
 * A code from caller-supplied randomness, so the generator is testable and the
 * caller decides where entropy comes from (crypto.getRandomValues in practice).
 *
 * Modulo over a 27-symbol alphabet leaves a negligible bias; it is a coupon
 * code, not a key, and uniqueness is enforced by the database.
 */
export function voucherCodeFrom(bytes: Uint8Array): string {
  if (bytes.length < CODE_LENGTH) {
    throw new Error(`voucherCodeFrom needs at least ${CODE_LENGTH} bytes`);
  }
  let body = "";
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    body += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${CODE_PREFIX}-${body.slice(0, 4)}-${body.slice(4)}`;
}

/** What someone typed, as the code we store: upper case, hyphens rebuilt. */
export function normaliseVoucherCode(raw: string): string {
  const bare = raw.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^GLAM/, "");
  if (bare.length !== CODE_LENGTH) return "";
  return `${CODE_PREFIX}-${bare.slice(0, 4)}-${bare.slice(4)}`;
}

export function isValidVoucherCode(raw: string): boolean {
  return VOUCHER_CODE_PATTERN.test(normaliseVoucherCode(raw));
}

/** Two years on, to the same clock time. */
export function voucherExpiry(purchasedAt: Date): Date {
  const expires = new Date(purchasedAt.getTime());
  expires.setUTCMonth(expires.getUTCMonth() + VOUCHER_VALID_MONTHS);
  return expires;
}

export interface VoucherPurchase {
  amountMinor: number;
  recipientName: string;
  recipientEmail: string;
  purchaserName: string;
  purchaserEmail: string;
  message: string;
}

export type PurchaseProblem =
  | { field: "amountMinor"; reason: string }
  | { field: "recipientEmail" | "purchaserEmail"; reason: string }
  | { field: "recipientName" | "purchaserName"; reason: string }
  | { field: "message"; reason: string };

export const VOUCHER_MESSAGE_MAX = 300;

/** Loose on purpose: a real check is a delivered email, not a regex. */
const EMAIL = /^[^@\s]+@[^@\s.]+\.[^@\s]+$/;

/** Every problem with a purchase, so a form can show them all at once. */
export function purchaseProblems(input: VoucherPurchase): PurchaseProblem[] {
  const problems: PurchaseProblem[] = [];
  const amount = Math.round(input.amountMinor);

  if (!Number.isFinite(amount) || amount < VOUCHER_MIN_MINOR || amount > VOUCHER_MAX_MINOR) {
    problems.push({
      field: "amountMinor",
      reason: `Choose an amount between £${VOUCHER_MIN_MINOR / 100} and £${VOUCHER_MAX_MINOR / 100}.`,
    });
  } else if (amount % 100 !== 0) {
    problems.push({ field: "amountMinor", reason: "Use whole pounds." });
  }

  if (!input.recipientName.trim()) {
    problems.push({ field: "recipientName", reason: "Who is it for?" });
  }
  if (!input.purchaserName.trim()) {
    problems.push({ field: "purchaserName", reason: "Who is it from?" });
  }
  if (!EMAIL.test(input.recipientEmail.trim())) {
    problems.push({ field: "recipientEmail", reason: "We need a working email to send it to." });
  }
  if (!EMAIL.test(input.purchaserEmail.trim())) {
    problems.push({ field: "purchaserEmail", reason: "We need your email for the receipt." });
  }
  if (input.message.length > VOUCHER_MESSAGE_MAX) {
    problems.push({
      field: "message",
      reason: `Keep the message under ${VOUCHER_MESSAGE_MAX} characters.`,
    });
  }

  return problems;
}

export type VoucherState = "PENDING_PAYMENT" | "ACTIVE" | "SPENT" | "EXPIRED" | "CANCELLED";

export interface VoucherRecord {
  balanceMinor: number;
  expiresAt: Date;
  paidAt: Date | null;
  cancelledAt: Date | null;
}

/**
 * What a voucher is right now.
 *
 * Expiry is read from the clock rather than written by a job, so a voucher
 * cannot sit "active" because a scheduled task failed to run.
 */
export function voucherState(voucher: VoucherRecord, now: Date): VoucherState {
  if (voucher.cancelledAt) return "CANCELLED";
  if (!voucher.paidAt) return "PENDING_PAYMENT";
  if (voucher.balanceMinor <= 0) return "SPENT";
  if (voucher.expiresAt.getTime() <= now.getTime()) return "EXPIRED";
  return "ACTIVE";
}

/** Whether a voucher can pay for something now. */
export function isSpendable(voucher: VoucherRecord, now: Date): boolean {
  return voucherState(voucher, now) === "ACTIVE";
}

/* ------------------------------------------------------------------------ *
 * Redemption
 * ------------------------------------------------------------------------ */

/**
 * Why a voucher cannot be spent right now, or null if it can.
 *
 * Worded for the person at the checkout, not the log.
 */
export function redemptionProblem(voucher: VoucherRecord, now: Date): string | null {
  switch (voucherState(voucher, now)) {
    case "ACTIVE":
      return null;
    case "PENDING_PAYMENT":
      return "That voucher has not been paid for yet.";
    case "SPENT":
      return "That voucher has nothing left on it.";
    case "EXPIRED":
      return "That voucher has expired.";
    case "CANCELLED":
      return "That voucher has been cancelled.";
  }
}

export interface VoucherApplication {
  /** Taken off the voucher for this booking. */
  appliedMinor: number;
  /** What the card is charged once the voucher is applied. */
  cardChargeMinor: number;
  /** Left on the voucher afterwards. */
  remainingBalanceMinor: number;
  /**
   * True when the voucher covers everything and no card is charged at all.
   *
   * This is the case that matters to the payment path, not a detail: with
   * nothing to authorise there is no hold to capture, so the vendor's payout
   * has to come from the platform balance, where the voucher money already
   * sits. Stripe cannot authorise £0.
   */
  fullyCovered: boolean;
}

/**
 * How much of a voucher a charge uses.
 *
 * Deliberately NOT settlement.ts's `discountMinor`. That is a GLAMNET-funded
 * promo, clamped to GLAMNET's own share of the booking so the vendor's payout
 * never moves. A voucher is the customer's money, already taken: it can cover
 * the whole charge, and the vendor is still owed in full either way. Applying
 * it through the promo path would both refuse most of its value and charge it
 * to our margin twice over.
 *
 * So this runs after settle(), on the charge it produced, and touches nothing
 * else in the split.
 */
export function applyVoucher(input: {
  chargeMinor: number;
  balanceMinor: number;
}): VoucherApplication {
  const charge = Math.max(0, Math.round(input.chargeMinor));
  const balance = Math.max(0, Math.round(input.balanceMinor));
  const appliedMinor = Math.min(charge, balance);

  return {
    appliedMinor,
    cardChargeMinor: charge - appliedMinor,
    remainingBalanceMinor: balance - appliedMinor,
    // A charge of nothing is not "fully covered" by a voucher; nothing was
    // covered. Without this an empty basket would read as a paid one.
    fullyCovered: charge > 0 && appliedMinor === charge,
  };
}

/**
 * Booking statuses in which a voucher may still go on or come off: the
 * booking is live and nothing has been taken yet. Not REQUESTED or BROADCAST:
 * those are left over from the retired request-to-many flow, can't take a
 * card and are ended as soon as they're noticed (endLeftoverRequests), which
 * gives back any voucher already on them.
 */
const VOUCHER_CHANGEABLE_STATUSES = [
  "ACCEPTED",
  "CONFIRMED",
  "ADDRESS_UNLOCKED",
  "PROVIDER_EN_ROUTE",
  "ARRIVED",
  "IN_PROGRESS",
];

/**
 * Payment states in which the amount is not yet fixed. A pending hold is
 * among them only because the server lets it go and the checkout starts a
 * fresh one for the new amount (see applyVoucherToBooking).
 */
const VOUCHER_CHANGEABLE_PAYMENTS = ["NOT_STARTED", "PENDING_AUTHORISATION", "CARD_SAVED"];

/**
 * Why a voucher can't be put on, or taken off, this booking now — or null.
 *
 * Once a hold is authorised the amount is fixed; once money has been taken,
 * refunded or let go, taking a voucher off would hand back value the booking
 * has already spent, or that a cancellation already returned.
 */
export function voucherChangeProblem(booking: { status: string; paymentStatus: string }): string | null {
  if (booking.paymentStatus === "AUTHORISED" || booking.paymentStatus === "ESCROW_RELEASED") {
    return "This booking is already paid for.";
  }
  if (!VOUCHER_CHANGEABLE_STATUSES.includes(booking.status)) {
    return "This booking can no longer take a gift voucher.";
  }
  if (!VOUCHER_CHANGEABLE_PAYMENTS.includes(booking.paymentStatus)) {
    return "The voucher on this booking can't be changed now.";
  }
  return null;
}
