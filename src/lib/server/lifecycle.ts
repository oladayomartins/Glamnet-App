import { prisma } from "./prisma";
import { BookingError } from "./booking-service";
import {
  NEXT_STATUS,
  nextStatusFor,
  type AnyBookingStatus,
  type BookingStatus,
} from "@/lib/domain/types";
import { voidPaymentForBooking } from "./escrow";
import { addressUnlockOpensAt, canUnlockAddressAt } from "@/lib/domain/address-unlock";
import { formatDayTime } from "@/lib/format";

/** Statuses a booking may be cancelled from. */
const CANCELLABLE: AnyBookingStatus[] = [
  "REQUESTED",
  "BROADCAST",
  "ACCEPTED",
  "CONFIRMED",
  "ADDRESS_UNLOCKED",
  "PROVIDER_EN_ROUTE",
];

function isLifecycleStatus(status: string): status is BookingStatus {
  return status in NEXT_STATUS;
}

/**
 * Whether `to` is a legal transition from `from`.
 *
 * The lifecycle is strictly linear (spec §8) with two escapes: any booking that
 * has not yet started may be cancelled, and a completed booking may be
 * disputed. Nothing may move backwards. A booking at the vendor's own
 * premises skips the address and travel steps, which have no meaning there.
 *
 * The 24-hour limit on disputes is a matter of time, not of status, and is
 * enforced by the dispute service rather than here.
 */
export function canTransition(
  from: AnyBookingStatus,
  to: AnyBookingStatus,
  serviceLocation = "CUSTOMER_ADDRESS",
): boolean {
  if (to === "CANCELLED") return CANCELLABLE.includes(from);
  if (to === "DISPUTED") {
    return from === "COMPLETED" || from === "REVIEWED" || from === "PAYMENT_RELEASED";
  }
  if (!isLifecycleStatus(from)) return false;
  return nextStatusFor(from, serviceLocation) === to;
}

/** Payment states that mean the client's card is not held. */
const UNPAID_PAYMENT_STATUSES = new Set(["PENDING_AUTHORISATION", "AUTHORISATION_FAILED"]);

// Re-exported for callers that only need the plain chain.
export { NEXT_STATUS };

/**
 * Advance a booking's operational status. The booking's NORMAL/EMERGENCY
 * classification is never touched here — it is fixed at creation and retained
 * through completion (spec §8).
 */
export async function transitionBooking(
  bookingId: string,
  to: AnyBookingStatus,
  actor: string,
  note = "",
) {
  const updated = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new BookingError("Booking not found.", "NOT_FOUND", 404);

    const from = booking.status as AnyBookingStatus;
    if (!canTransition(from, to, booking.serviceLocation)) {
      throw new BookingError(
        `Cannot move a booking from ${from} to ${to}.`,
        "INVALID_TRANSITION",
        409,
      );
    }
    // A job only moves forward once the client's card is secured. Without
    // this a vendor could confirm a checkout whose card was never held (and
    // that the abandoned-checkout sweep would then never release), or unlock
    // the address and travel to a client whose card had failed.
    if (UNPAID_PAYMENT_STATUSES.has(booking.paymentStatus) && to !== "CANCELLED") {
      throw new BookingError(
        "The client's card isn't secured yet, so this job can't move forward. It will once they have paid.",
        "INVALID_TRANSITION",
        402,
      );
    }

    // The address is for travelling, not for reading days ahead: it opens a
    // set time before the appointment (see lib/domain/address-unlock).
    if (to === "ADDRESS_UNLOCKED" && !canUnlockAddressAt(booking.appointmentStartAt, new Date())) {
      throw new BookingError(
        `You can unlock the address from ${formatDayTime(addressUnlockOpensAt(booking.appointmentStartAt))}, when it's nearly time to set off.`,
        "INVALID_TRANSITION",
        409,
      );
    }

    // Guarded on the status just read. A plain update let a step that lost a
    // race win anyway — a vendor tapping "On my way" as the customer
    // cancelled put the booking back to PROVIDER_EN_ROUTE, hold already gone.
    const claimed = await tx.booking.updateMany({
      where: { id: bookingId, status: from },
      data: {
        status: to,
        // The address is released to the vendor only at this step.
        ...(to === "ADDRESS_UNLOCKED" ? { addressUnlocked: true } : {}),
        ...(to === "CANCELLED" ? { cancelledReason: note } : {}),
        ...(to === "DISPUTED"
          ? { settlementStatus: "DISPUTED", disputeReason: note, disputedAt: new Date() }
          : {}),
      },
    });
    if (claimed.count === 0) {
      throw new BookingError(
        "This booking changed a moment ago. Refresh to see where it stands.",
        "CONTENDED",
        409,
      );
    }
    const updated = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });

    await tx.bookingStatusEvent.create({
      data: { bookingId, fromStatus: from, toStatus: to, actor, note },
    });

    // Completing a job credits the vendor's record, which feeds match ranking.
    if (to === "COMPLETED" && booking.providerId) {
      await tx.provider.update({
        where: { id: booking.providerId },
        data: { completedBookings: { increment: 1 } },
      });
    }

    // A cancellation releases the calendar hold and closes any open invitations.
    if (to === "CANCELLED") {
      await tx.bookingBroadcast.updateMany({
        where: { bookingId, status: "PENDING" },
        data: { status: "EXPIRED" },
      });
    }

    return updated;
  });

  // After the commit: a cancelled booking lets go of the card hold. A failed
  // void is logged, not thrown — the cancellation itself stands, and an
  // uncaptured hold lapses on its own.
  if (to === "CANCELLED") await voidPaymentForBooking(updated);

  return updated;
}

/**
 * Record a customer rating and move the booking to REVIEWED.
 *
 * Reviews follow the release of payment; they no longer gate it. The review
 * log is append-only from the customer's side: once written it cannot be
 * edited, because REVIEWED has no way back to PAYMENT_RELEASED.
 */
export async function reviewBooking(
  bookingId: string,
  rating: number,
  note = "",
  actor = "CUSTOMER",
) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new BookingError("Rating must be a whole number from 1 to 5.", "INVALID_TRANSITION");
  }
  // Say so plainly rather than "Cannot move a booking from REVIEWED to
  // REVIEWED", which is what the transition check would report.
  const current = await prisma.booking.findUnique({ where: { id: bookingId }, select: { status: true } });
  if (current?.status === "REVIEWED") {
    throw new BookingError("You've already reviewed this booking — thank you.", "INVALID_TRANSITION", 409);
  }
  await transitionBooking(bookingId, "REVIEWED", actor, `Rated ${rating}/5.`);
  return prisma.booking.update({
    where: { id: bookingId },
    data: { rating, reviewNote: note.trim() },
  });
}
