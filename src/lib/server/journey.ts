import { prisma } from "./prisma";
import { BookingError } from "./booking-service";
import {
  CLIENT_ARRIVED,
  CLIENT_EN_ROUTE,
  PROGRESS_EVENTS,
  clientProgress,
  clientStepBlocker,
  type ClientStep,
} from "@/lib/domain/journey";

/**
 * A client going to the vendor's workspace says they've set off, or that
 * they're there. Recorded in the booking's history and pushed to the vendor.
 * Home service has no such step: there the vendor does the travelling.
 */
export async function recordClientStep(bookingId: string, customerId: string, step: ClientStep, now = new Date()) {
  await prisma.$transaction(async (tx) => {
    // One at a time per booking, so a double tap tells the vendor once.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`journey:${bookingId}`}))`;
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      select: {
        customerId: true,
        providerId: true,
        status: true,
        paymentStatus: true,
        bookingType: true,
        serviceLocation: true,
        appointmentStartAt: true,
        reservedUntilAt: true,
        customer: { select: { name: true } },
        events: PROGRESS_EVENTS,
      },
    });
    if (!booking || booking.customerId !== customerId) throw new BookingError("Booking not found.", "NOT_FOUND", 404);
    const blocker = clientStepBlocker(booking, now);
    if (blocker) throw new BookingError(blocker, "INVALID_TRANSITION", 409);

    const { enRouteAt, arrivedAt } = clientProgress(booking.events);
    if (arrivedAt || (step === CLIENT_EN_ROUTE && enRouteAt)) return;

    // Setting off settles the time: a new one still being discussed lapses.
    await tx.booking.updateMany({
      where: { id: bookingId, rescheduleStartAt: { not: null } },
      data: { rescheduleStartAt: null, rescheduleBy: "", rescheduleRequestedAt: null },
    });
    await tx.bookingStatusEvent.create({
      data: { bookingId, fromStatus: booking.status, toStatus: step, actor: "CUSTOMER" },
    });
    const name = booking.customer.name.trim().split(/\s+/)[0] || "Your client";
    await tx.notification.create({
      data: {
        bookingId,
        audience: "PROVIDER",
        providerId: booking.providerId,
        channel: "PUSH",
        bookingType: booking.bookingType,
        ...(step === CLIENT_ARRIVED
          ? { title: "Your client has arrived", body: `${name} is here. Begin work when you're ready.` }
          : { title: "Your client is on the way", body: `${name} has set off for your workspace.` }),
      },
    });
  });
}
