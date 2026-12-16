import { z } from "zod";
import { prisma } from "../prisma";
import { heldAmountOf, releaseHeldPayouts } from "../held-payouts";
import { formatMoney } from "@/lib/domain/pricing";
import { AdminError, audit } from "./core";

export const payoutReviewInput = z.object({
  /** How much of the refund to take off the vendor's held payout. */
  clawbackMinor: z.number().int().min(0).max(10_000_000),
  note: z.string().trim().min(5, "Say briefly why — the vendor sees this if anything is taken off.").max(1_000),
});

/** Bounds for the admin's choice: what is still held, and what was refunded but not yet recovered. */
export function payoutReviewLimits(booking: Parameters<typeof heldAmountOf>[0] & { refundedMinor: number }) {
  const heldMinor = heldAmountOf(booking);
  return { heldMinor, maxClawbackMinor: Math.max(0, Math.min(heldMinor, booking.refundedMinor - booking.clawbackMinor)) };
}

/**
 * Settle a held payout paused after a refund made in the Stripe dashboard:
 * record how much of it the vendor bears (taken off the held payout, as a
 * clawback; GLAMNET covers the rest), then let the payout go as usual.
 */
export async function settlePayoutReview(actorEmail: string, bookingId: string, raw: unknown) {
  const input = payoutReviewInput.parse(raw);
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) throw new AdminError("Booking not found.", 404, "NOT_FOUND");
  if (!booking.payoutHeld || !booking.payoutReviewNote) throw new AdminError("This booking's payout isn't waiting for a decision.");

  const { heldMinor, maxClawbackMinor } = payoutReviewLimits(booking);
  if (input.clawbackMinor > maxClawbackMinor) {
    throw new AdminError(
      `Take off at most ${formatMoney(maxClawbackMinor)}: no more than the payout still held or the refund not yet recovered.`,
      422,
    );
  }

  const summary =
    input.clawbackMinor > 0
      ? `${formatMoney(input.clawbackMinor)} of the Stripe refund taken off the vendor's held payout; ${formatMoney(heldMinor - input.clawbackMinor)} to be paid`
      : `GLAMNET covers the Stripe refund; the vendor's held payout of ${formatMoney(heldMinor)} stands`;

  await prisma.$transaction(async (tx) => {
    // Claimed on the note, so two admins can't both settle it.
    const claimed = await tx.booking.updateMany({
      where: { id: bookingId, payoutHeld: true, payoutReviewNote: { not: "" }, clawbackMinor: booking.clawbackMinor },
      data: { payoutReviewNote: "", clawbackMinor: booking.clawbackMinor + input.clawbackMinor },
    });
    if (claimed.count === 0) throw new AdminError("Someone has just settled this payout.");
    await tx.bookingStatusEvent.create({
      data: {
        bookingId,
        fromStatus: booking.status,
        toStatus: booking.status,
        actor: "ADMIN",
        note: `Held payout settled: ${summary}. ${input.note}`.slice(0, 1_000),
      },
    });
    if (input.clawbackMinor > 0 && booking.providerId) {
      await tx.notification.create({
        data: {
          bookingId,
          audience: "PROVIDER",
          providerId: booking.providerId,
          channel: "PUSH",
          bookingType: booking.bookingType,
          title: "A payout was adjusted",
          body: `${formatMoney(input.clawbackMinor)} was deducted from a held payout after a refund to your client. ${input.note}`.slice(0, 500),
        },
      });
    }
  });
  await audit(actorEmail, "booking.payout_review", { type: "Booking", id: bookingId }, `${summary} — ${input.note}`);

  // Paid now if the vendor can be; otherwise it waits with their other held payouts.
  if (booking.providerId) {
    await releaseHeldPayouts(booking.providerId).catch((error) => console.error(`releaseHeldPayouts after review: ${bookingId}`, error));
  }
  return prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
}
