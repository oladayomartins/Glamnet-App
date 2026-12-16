/**
 * Clients who repeatedly withhold their 4-digit PIN (Terms §4, "Misuse of
 * the PIN hold").
 *
 * Two things count as a withheld PIN, over the last {@link PIN_WITHHOLDING_WINDOW_DAYS} days:
 *   - the job was finished, the client never gave the PIN and never reported
 *     a problem, so the payment released itself after 24 hours;
 *   - the client reported a problem and an admin ruled it with no refund.
 *
 * One of either is ordinary (a forgotten PIN, an honest complaint that
 * didn't hold up). Repeats are what the Terms call misuse. The flag only
 * tells admins; suspending the account stays their decision.
 */

/** How far back incidents count. */
export const PIN_WITHHOLDING_WINDOW_DAYS = 365;

/** Incidents at which an admin is asked to keep an eye on the client. */
export const PIN_WITHHOLDING_WATCH_AT = 2;

/** Incidents at which the client is flagged as a repeat withholder, and admins are notified. */
export const PIN_WITHHOLDING_FLAG_AT = 3;

export type PinWithholdingLevel = "NONE" | "WATCH" | "REPEAT";

export interface PinWithholdingCounts {
  /** Payments that released themselves because the PIN was never given. */
  autoReleased: number;
  /** Service disputes ruled with no refund. */
  rejectedDisputes: number;
}

export function pinWithholdingIncidents(counts: PinWithholdingCounts): number {
  return counts.autoReleased + counts.rejectedDisputes;
}

export function pinWithholdingLevel(counts: PinWithholdingCounts): PinWithholdingLevel {
  const incidents = pinWithholdingIncidents(counts);
  if (incidents >= PIN_WITHHOLDING_FLAG_AT) return "REPEAT";
  if (incidents >= PIN_WITHHOLDING_WATCH_AT) return "WATCH";
  return "NONE";
}

/** The start of the counting window. */
export function pinWithholdingSince(now: Date): Date {
  return new Date(now.getTime() - PIN_WITHHOLDING_WINDOW_DAYS * 24 * 60 * 60_000);
}

export const PIN_WITHHOLDING_LABEL: Record<Exclude<PinWithholdingLevel, "NONE">, string> = {
  WATCH: "PIN withheld before",
  REPEAT: "Repeat PIN withholder",
};
