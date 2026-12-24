import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { errorResponse } from "@/lib/api/respond";
import { parseQueryDate } from "@/lib/api/parse-date";
import { BookingError } from "@/lib/server/booking-service";
import { CALENDAR_HOLDING_STATUSES } from "@/lib/server/schedules";
import { releaseAbandonedCheckouts } from "@/lib/server/storefront";
import { PROGRESS_EVENTS, flowOf, journeyStage, stageCopy } from "@/lib/domain/journey";
import { vendorPaymentState } from "@/lib/domain/booking-payment";
import {
  addDays,
  startOfLocalDay,
  startOfWeek,
} from "@/lib/domain/availability";
import { TRANSITION_BUFFER_MINUTES } from "@/lib/domain/constants";
import { getSessionUser } from "@/lib/auth/session";

/**
 * GET /api/providers/:id/calendar?view=day|week&date=ISO
 *
 * Everything the vendor calendar needs (spec §2): confirmed appointments, the
 * reserved period including the 15-minute buffer, blocked periods and the
 * working windows the day view is drawn against. Emergency bookings are tagged
 * so the UI can identify them. A time held for an unpaid checkout says only
 * that it is held: it isn't a booking, so no client, services or earnings.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;

    // A vendor's calendar is theirs alone; admins may also view it.
    const viewer = await getSessionUser();
    if (!viewer || (viewer.role !== "ADMIN" && viewer.providerId !== id)) {
      return NextResponse.json(
        { error: { code: "FORBIDDEN", message: "Not your calendar." } },
        { status: 403 },
      );
    }
    const search = new URL(request.url).searchParams;
    const view = search.get("view") === "week" ? "week" : "day";
    const anchor = search.has("date")
      ? parseQueryDate(search.get("date"))
      : new Date();

    if (!anchor) {
      throw new BookingError(
        "Invalid date. Use YYYY-MM-DD or an ISO 8601 timestamp.",
        "NOT_FOUND",
        400,
      );
    }

    const from = view === "week" ? startOfWeek(anchor) : startOfLocalDay(anchor);
    const to = addDays(from, view === "week" ? 7 : 1);

    const provider = await prisma.provider.findUnique({
      where: { id },
      include: { availability: { orderBy: { dayOfWeek: "asc" } } },
    });
    if (!provider) throw new BookingError("Vendor not found.", "NOT_FOUND", 404);

    // A checkout nobody finished stops holding the vendor's time.
    await releaseAbandonedCheckouts(id).catch((error) =>
      console.error("[calendar] could not release unpaid checkouts", id, error),
    );

    const bookings = await prisma.booking.findMany({
      where: {
        providerId: id,
        status: { in: [...CALENDAR_HOLDING_STATUSES] },
        appointmentStartAt: { lt: to },
        reservedUntilAt: { gt: from },
      },
      orderBy: { appointmentStartAt: "asc" },
      include: {
        items: true,
        events: PROGRESS_EVENTS,
        customer: { select: { name: true } },
        hub: { select: { name: true, sector: true } },
      },
    });

    const timeOff = await prisma.providerTimeOff.findMany({
      where: { providerId: id, startAt: { lt: to }, endAt: { gt: from } },
      orderBy: { startAt: "asc" },
    });

    return NextResponse.json({
      view,
      from: from.toISOString(),
      to: to.toISOString(),
      transitionBufferMinutes: TRANSITION_BUFFER_MINUTES,
      workingWindows: provider.availability.map((window) => ({
        dayOfWeek: window.dayOfWeek,
        startMinute: window.startMinute,
        endMinute: window.endMinute,
      })),
      entries: bookings.map((booking) => {
        const payment = vendorPaymentState(booking);
        const held = payment === "HELD";
        const stage = journeyStage(booking, booking.events);
        const flow = flowOf(booking.serviceLocation);
        return {
          id: booking.id,
          payment,
          bookingType: held ? "NORMAL" : booking.bookingType,
          status: stage,
          statusLabel: stageCopy(flow, stage, "PROVIDER")?.label ?? null,
          isHomeService: !held && flow === "HOME",
          appointmentStartAt: booking.appointmentStartAt.toISOString(),
          /** End of the billable service. */
          appointmentEndAt: new Date(
            booking.appointmentStartAt.getTime() +
              booking.serviceDurationMinutes * 60_000,
          ).toISOString(),
          /** End of the calendar lock, i.e. including the transition buffer. */
          reservedUntilAt: booking.reservedUntilAt.toISOString(),
          serviceDurationMinutes: booking.serviceDurationMinutes,
          reservedDurationMinutes: booking.reservedDurationMinutes,
          customerName: held ? "" : booking.customer.name,
          sector: booking.hub.sector,
          services: held ? [] : booking.items.map((item) => item.name),
          // Not counted until the client's payment is in place.
          earningsMinor: payment === "OK" ? booking.providerEarningsMinor : 0,
        };
      }),
      blocks: timeOff.map((block) => ({
        id: block.id,
        startAt: block.startAt.toISOString(),
        endAt: block.endAt.toISOString(),
        reason: block.reason,
      })),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
