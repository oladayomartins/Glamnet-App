import { prisma } from "./prisma";
import { parseBookingRef } from "@/lib/domain/booking-reference";

type Party = { email: string; appUserId: string | null } | null;
type Candidate = { id: string; customer: Party; provider: Party };

export type Sender = { email: string; appUserId: string | null };

/** The booking's customer or vendor is the person who sent the enquiry. */
export function isSendersBooking(booking: { customer: Party; provider: Party }, sender: Sender): boolean {
  const email = sender.email.trim().toLowerCase();
  return [booking.customer, booking.provider].some(
    (party) =>
      party !== null &&
      ((sender.appUserId !== null && party.appUserId === sender.appUserId) || party.email.toLowerCase() === email),
  );
}

const partySelect = { select: { email: true, appUserId: true } } as const;

/**
 * Find the booking a support enquiry is about from what the sender typed.
 * A short reference can, rarely, end more than one booking's id: the sender's
 * own booking wins, otherwise it only counts when it is the only match.
 * Null when nothing matches, so the inbox never links a guess.
 */
export async function resolveBookingRef(raw: string, sender: Sender): Promise<string | null> {
  const parsed = parseBookingRef(raw);
  if (!parsed) return null;

  const candidates: Candidate[] = await prisma.booking.findMany({
    where: "id" in parsed ? { id: parsed.id } : { id: { endsWith: parsed.suffix } },
    select: { id: true, customer: partySelect, provider: partySelect },
    take: 10,
  });

  const theirs = candidates.filter((booking) => isSendersBooking(booking, sender));
  if (theirs.length === 1) return theirs[0].id;
  if (theirs.length === 0 && candidates.length === 1) return candidates[0].id;
  return null;
}
