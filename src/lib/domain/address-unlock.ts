/**
 * When a vendor may see the client's street address.
 *
 * Until the ADDRESS_UNLOCKED step the vendor has only the sector. That step
 * used to be legal any time after CONFIRMED, so a vendor could confirm a job
 * a week out, read the client's home address straight away and then cancel
 * for free (a vendor cancellation costs the client nothing). The address is
 * only needed to travel, so it opens a fixed lead time before the
 * appointment: enough to plan a journey across the broadcast radius, and
 * short enough that the address isn't handed out days ahead.
 *
 * An emergency booking made inside the lead time unlocks immediately, since
 * its opening time is already past.
 */
export const ADDRESS_UNLOCK_LEAD_MINUTES = 3 * 60;

/** The moment the vendor may unlock the address for a given appointment. */
export function addressUnlockOpensAt(appointmentStartAt: Date): Date {
  return new Date(appointmentStartAt.getTime() - ADDRESS_UNLOCK_LEAD_MINUTES * 60_000);
}

/** Whether the address may be unlocked now. */
export function canUnlockAddressAt(appointmentStartAt: Date, now: Date): boolean {
  return now.getTime() >= addressUnlockOpensAt(appointmentStartAt).getTime();
}
