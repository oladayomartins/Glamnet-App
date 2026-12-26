/**
 * The commission and fee rates the money runs on, as one value. An admin sets
 * them (PlatformFeeConfig); with nothing set, these defaults apply — they are
 * the rates the marketplace launched with.
 *
 * The defaults are the GLAMNET policy's introductory launch rates (§4.2):
 * 0% marketplace commission on every booking, a flat 2% payment processing
 * allocation taken from the vendor's payout, and a £0.50 customer booking fee
 * on marketplace bookings. Late cancellations and missed appointments forfeit
 * up to 50% of the booking (§5.2).
 *
 * Every pricing, settlement and cancellation function takes a FeeRates
 * argument rather than reading a constant, so a rate an admin publishes is the
 * rate a booking is charged, and a booking made before the change keeps the
 * rates it was made under.
 */

export interface FeeRates {
  /** Rule B: new client found through the marketplace or an emergency request. Basis points. */
  discoveryCommissionBps: number;
  /** Rule A: the vendor's own link and repeat clients. Basis points. */
  repeatCommissionBps: number;
  /** Payment processing allocation taken from the vendor's payout on every booking. Basis points. */
  cardFeeBps: number;
  /** The fixed part of that allocation, once per booking. Pence. */
  cardFeeFixedMinor: number;
  /**
   * The client's booking fee, the same on every booking: through the
   * marketplace or the vendor's own link. One fee leaves the client no reason
   * to dodge marketplace attribution. Pence.
   */
  trustFeeMinor: number;
  /** Late cancellation, as a share of the service price. Basis points. */
  lateCancellationFeeBps: number;
  /** Missed appointment, as a share of the booking (service price plus travel). Basis points. */
  noShowFeeBps: number;
  /** Home-visit travel fee. Pence. */
  travelFeeMinor: number;
}

export const DEFAULT_FEE_RATES: FeeRates = {
  discoveryCommissionBps: 0,
  repeatCommissionBps: 0,
  cardFeeBps: 200,
  // Zero here, so bookings made before it was introduced (which carry no rate
  // row) keep the rates they were made under. The 25p is published as a rate.
  cardFeeFixedMinor: 0,
  trustFeeMinor: 50,
  lateCancellationFeeBps: 5_000,
  noShowFeeBps: 5_000,
  travelFeeMinor: 500,
};

/**
 * The most the new-client discovery fee may be (policy §4.2: "up to 20%"),
 * and the notice vendors must be given before any commission rises.
 */
export const MAX_DISCOVERY_COMMISSION_BPS = 2_000;
export const COMMISSION_CHANGE_NOTICE_DAYS = 30;

/** The most a late cancellation or missed appointment may forfeit (policy §5.2: 50%). */
export const MAX_FORFEIT_BPS = 5_000;

/**
 * What an admin may set each rate to. Commission caps at the policy's 20%
 * discovery fee and cancellation fees at its 50% forfeit, so the published
 * terms can never be outrun by a setting. Money caps are a guard against a
 * stray zero, not policy.
 */
export const FEE_RATE_LIMITS: Record<keyof FeeRates, { max: number; unit: "bps" | "pence" }> = {
  discoveryCommissionBps: { max: MAX_DISCOVERY_COMMISSION_BPS, unit: "bps" },
  repeatCommissionBps: { max: MAX_DISCOVERY_COMMISSION_BPS, unit: "bps" },
  cardFeeBps: { max: 1_000, unit: "bps" },
  cardFeeFixedMinor: { max: 500, unit: "pence" },
  trustFeeMinor: { max: 5_000, unit: "pence" },
  lateCancellationFeeBps: { max: MAX_FORFEIT_BPS, unit: "bps" },
  noShowFeeBps: { max: MAX_FORFEIT_BPS, unit: "bps" },
  travelFeeMinor: { max: 10_000, unit: "pence" },
};

export const FEE_RATE_KEYS = Object.keys(DEFAULT_FEE_RATES) as (keyof FeeRates)[];

/** Plain names, for admin screens, errors and the audit log. */
export const FEE_RATE_LABELS: Record<keyof FeeRates, string> = {
  discoveryCommissionBps: "New-client commission",
  repeatCommissionBps: "Own-link and repeat commission",
  cardFeeBps: "Payment processing allocation",
  cardFeeFixedMinor: "Payment processing allocation, per booking",
  trustFeeMinor: "Customer booking fee",
  lateCancellationFeeBps: "Late cancellation fee",
  noShowFeeBps: "Missed appointment fee",
  travelFeeMinor: "Travel fee",
};

/** "30%" for a rate, "£0.50" for an amount. */
export function formatRate(key: keyof FeeRates, value: number): string {
  return key.endsWith("Bps") ? percent(value) : `£${(value / 100).toFixed(2)}`;
}

/** A row from the database (or nothing) as FeeRates. */
export function feeRatesFrom(row: Partial<FeeRates> | null | undefined): FeeRates {
  if (!row) return DEFAULT_FEE_RATES;
  const rates = { ...DEFAULT_FEE_RATES };
  for (const key of FEE_RATE_KEYS) {
    const value = row[key];
    if (typeof value === "number" && Number.isFinite(value)) rates[key] = value;
  }
  return rates;
}

/** Why a set of rates can't be published, or null. */
export function feeRatesProblem(rates: FeeRates): string | null {
  for (const key of FEE_RATE_KEYS) {
    const value = rates[key];
    const limit = FEE_RATE_LIMITS[key];
    const name = FEE_RATE_LABELS[key];
    if (!Number.isInteger(value) || value < 0) return `${name} can't be negative.`;
    if (value > limit.max) return `${name} can be at most ${formatRate(key, limit.max)}.`;
  }
  if (rates.noShowFeeBps < rates.lateCancellationFeeBps) {
    return "A missed appointment can't cost less than a late cancellation.";
  }
  return null;
}

/**
 * Whether a change makes vendors pay more: a higher commission or processing
 * allocation. The policy (§4.2) promises vendors at least 30 days' written
 * notice of that, so such a change is scheduled rather than applied at once.
 * Customer-side fees (booking fee, cancellation shares) are shown before
 * every booking and apply straight away.
 */
export function costsVendorsMore(before: FeeRates, after: FeeRates): boolean {
  return (
    after.discoveryCommissionBps > before.discoveryCommissionBps ||
    after.repeatCommissionBps > before.repeatCommissionBps ||
    after.cardFeeBps > before.cardFeeBps ||
    after.cardFeeFixedMinor > before.cardFeeFixedMinor
  );
}

/** The card fee as vendors read it: "2%", or "2% + 25p" with a fixed part. */
export function cardFeeLabel(rates: Pick<FeeRates, "cardFeeBps" | "cardFeeFixedMinor">): string {
  const fixed = rates.cardFeeFixedMinor;
  if (fixed <= 0) return percent(rates.cardFeeBps);
  const amount = fixed < 100 ? `${fixed}p` : `£${(fixed / 100).toFixed(2)}`;
  return rates.cardFeeBps > 0 ? `${percent(rates.cardFeeBps)} + ${amount}` : amount;
}

/**
 * A fee change in plain words, one phrase per rate that moves, for the public
 * pages. The two parts of the card fee read as one: "2% to 2% + 25p".
 */
export function feeChangeWords(before: FeeRates, after: FeeRates): string[] {
  const words: string[] = [];
  const cardBefore = cardFeeLabel(before);
  const cardAfter = cardFeeLabel(after);
  if (cardBefore !== cardAfter) {
    words.push(`the Payment Processing Allocation changes from ${cardBefore} to ${cardAfter} per booking`);
  }
  for (const key of FEE_RATE_KEYS) {
    if (key === "cardFeeBps" || key === "cardFeeFixedMinor" || before[key] === after[key]) continue;
    words.push(`the ${FEE_RATE_LABELS[key].toLowerCase()} changes from ${formatRate(key, before[key])} to ${formatRate(key, after[key])}`);
  }
  return words;
}

/** The earliest a change that costs vendors more may take effect. */
export function earliestVendorRiseAt(now: Date): Date {
  return new Date(now.getTime() + COMMISSION_CHANGE_NOTICE_DAYS * 24 * 60 * 60_000);
}

/** "30%", "2.5%", "0%". */
export function percent(bps: number): string {
  return `${Number((bps / 100).toFixed(2))}%`;
}
