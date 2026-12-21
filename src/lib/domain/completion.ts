/**
 * The contactless completion engine (Open Marketplace Directory §D, Flow 2).
 *
 *   1. The vendor finishes and uploads three photos of the finished work.
 *   2. The server issues a random 4-digit PIN to the customer's screen only.
 *   3. The customer reads it out; the vendor types it in. A match releases
 *      the card hold to the vendor and is final: the booking closes at once
 *      (closed_uncontestable). Giving the PIN confirms the service was done.
 *
 * A customer who is not happy keeps the PIN and reports the problem with
 * photos, within 2 hours of the appointment's end ("Mirror Check": problems
 * are raised before leaving, not from home days later). If the PIN is never
 * entered and no dispute is filed, the GLAMNET policy (§4.3) releases the
 * payout automatically 24 hours after the appointment's scheduled end.
 *
 * Cancellation and missed-appointment fees are not released by a PIN, so
 * they keep a 24-hour dispute window from the moment they are taken.
 *
 * The PIN proves the customer was present and satisfied at the end of the
 * appointment, which is what defeats a later "the vendor never came"
 * chargeback.
 */

/** Photos the vendor must upload before a release PIN is issued. */
export const REQUIRED_COMPLETION_PHOTOS = 3;

/** Wrong guesses allowed before the PIN is burned and must be reissued. */
export const MAX_PIN_ATTEMPTS = 5;

/**
 * New PINs a vendor may issue for one job. Reissuing resets the guesses, so
 * without a cap a script could reissue and guess until it hit the PIN and
 * release the money without the client. Two reissues allow 15 guesses in all:
 * room for a misheard number, a 0.15% chance for a guesser.
 */
export const MAX_PIN_REISSUES = 2;

/** How long a cancellation or missed-appointment fee can be disputed after it is taken. */
export const FEE_DISPUTE_WINDOW_HOURS = 24;

/**
 * How long after the appointment's end a customer holding the PIN may report
 * a problem with the service. After it they can no longer dispute; the
 * payment releases itself at {@link AUTO_RELEASE_HOURS}.
 */
export const SERVICE_DISPUTE_HOURS = 2;

/** Photos a customer must attach to a service dispute, and the most allowed. */
export const MIN_DISPUTE_PHOTOS = 1;
export const MAX_DISPUTE_PHOTOS = 5;

/** Hours after the scheduled end at which an unentered PIN's payout releases itself. */
export const AUTO_RELEASE_HOURS = 24;

/**
 * When a completed job's payout releases itself if the PIN is never entered:
 * {@link AUTO_RELEASE_HOURS} after the scheduled end, but never before the
 * customer's window to report a problem has closed. A vendor who marks the
 * job complete a day late would otherwise have it released by the next
 * hourly run, before the customer had any time to look at the work.
 */
export function autoReleaseAt(booking: {
  appointmentStartAt: Date;
  serviceDurationMinutes: number;
  completionPinIssuedAt?: Date | null;
}): Date {
  const scheduled =
    booking.appointmentStartAt.getTime() + (booking.serviceDurationMinutes + AUTO_RELEASE_HOURS * 60) * 60_000;
  const disputeCloses = serviceDisputeClosesAt({
    ...booking,
    completionPinIssuedAt: booking.completionPinIssuedAt ?? null,
  }).getTime();
  return new Date(Math.max(scheduled, disputeCloses));
}

/**
 * When the customer's chance to report a problem with the service closes:
 * {@link SERVICE_DISPUTE_HOURS} after the scheduled end, or after the PIN was
 * issued if the vendor finished late, so an overrunning appointment never
 * leaves the customer with no time at all.
 */
export function serviceDisputeClosesAt(booking: {
  appointmentStartAt: Date;
  serviceDurationMinutes: number;
  completionPinIssuedAt: Date | null;
}): Date {
  const scheduledEnd = booking.appointmentStartAt.getTime() + booking.serviceDurationMinutes * 60_000;
  const from = Math.max(scheduledEnd, booking.completionPinIssuedAt?.getTime() ?? 0);
  return new Date(from + SERVICE_DISPUTE_HOURS * 60 * 60_000);
}

/**
 * Whether the customer may still report a problem with the service: they are
 * holding the PIN (the job is COMPLETED and unreleased) and the 2-hour window
 * is open. Once the PIN is given there is no service dispute.
 */
export function canDisputeService(
  booking: {
    status: string;
    settlementStatus: string;
    appointmentStartAt: Date;
    serviceDurationMinutes: number;
    completionPinIssuedAt: Date | null;
  },
  now: Date,
): boolean {
  if (booking.status !== "COMPLETED" || booking.settlementStatus !== "OPEN") return false;
  return now.getTime() < serviceDisputeClosesAt(booking).getTime();
}

const PIN_PATTERN = /^\d{4}$/;

/**
 * Format a random integer as a 4-digit PIN. The caller supplies the
 * randomness (crypto.randomInt on the server) so this stays pure.
 */
export function formatPin(random: number): string {
  const value = Math.abs(Math.trunc(random)) % 10_000;
  return String(value).padStart(4, "0");
}

export function isWellFormedPin(pin: string): boolean {
  return PIN_PATTERN.test(pin);
}

/**
 * Compare two PINs without an early exit, so response timing does not reveal
 * how many leading digits were right.
 */
export function pinMatches(expected: string, given: string): boolean {
  if (!isWellFormedPin(expected) || !isWellFormedPin(given)) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ given.charCodeAt(index);
  }
  return difference === 0;
}

/** When a cancellation or missed-appointment fee taken at `takenAt` stops being disputable. */
export function disputeWindowClosesAt(takenAt: Date): Date {
  return new Date(takenAt.getTime() + FEE_DISPUTE_WINDOW_HOURS * 60 * 60_000);
}

/** RESOLVED: an admin has ruled on a dispute; final, like CLOSED_UNCONTESTABLE. */
export type SettlementStatus = "OPEN" | "DISPUTED" | "CLOSED_UNCONTESTABLE" | "RESOLVED";

/**
 * Whether the customer may still dispute money already taken: a cancellation
 * or missed-appointment fee, or a payment released before the PIN became
 * final (those bookings still carry their 24-hour window). A PIN release now
 * closes the booking, so this is false for it.
 *
 * Decided from the timestamps, not from the stored settlement status, so the
 * lockout holds to the second even if the sweep that writes
 * CLOSED_UNCONTESTABLE has not run yet.
 */
export function canDispute(
  booking: {
    escrowReleasedAt: Date | null;
    disputeWindowClosesAt: Date | null;
    settlementStatus: string;
  },
  now: Date,
): boolean {
  if (booking.settlementStatus !== "OPEN") return false;
  if (!booking.escrowReleasedAt || !booking.disputeWindowClosesAt) return false;
  return now.getTime() < booking.disputeWindowClosesAt.getTime();
}

/** The settlement status a booking should hold at `now`. */
export function effectiveSettlementStatus(
  booking: {
    disputeWindowClosesAt: Date | null;
    settlementStatus: string;
  },
  now: Date,
): SettlementStatus {
  if (booking.settlementStatus === "DISPUTED") return "DISPUTED";
  if (booking.settlementStatus === "RESOLVED") return "RESOLVED";
  if (booking.settlementStatus === "CLOSED_UNCONTESTABLE") {
    return "CLOSED_UNCONTESTABLE";
  }
  if (
    booking.disputeWindowClosesAt &&
    now.getTime() >= booking.disputeWindowClosesAt.getTime()
  ) {
    return "CLOSED_UNCONTESTABLE";
  }
  return "OPEN";
}
