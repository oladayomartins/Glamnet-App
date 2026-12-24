import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { errorResponse } from "@/lib/api/respond";
import { requireApiRole } from "@/lib/auth/api-guard";
import { BookingError } from "@/lib/server/booking-service";
import { liveVersion } from "@/lib/domain/journey";

export const dynamic = "force-dynamic";

/**
 * GET /api/bookings/:id/live — a short mark that changes when the booking
 * does. Open screens ask for it every few seconds and reload themselves only
 * when it differs.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireApiRole(["CUSTOMER", "PROVIDER", "ADMIN"]);
    if ("response" in auth) return auth.response;
    const { user } = auth;
    const { id } = await params;
    const booking = await prisma.booking.findUnique({
      where: { id },
      select: {
        customerId: true,
        providerId: true,
        status: true,
        paymentStatus: true,
        rescheduleStartAt: true,
        _count: { select: { events: true } },
      },
    });
    const mayView =
      booking &&
      (user.role === "ADMIN" ||
        (user.customerId && user.customerId === booking.customerId) ||
        (user.providerId && user.providerId === booking.providerId));
    if (!mayView) throw new BookingError("Booking not found.", "NOT_FOUND", 404);
    return NextResponse.json({ version: liveVersion({ ...booking, eventCount: booking._count.events }) });
  } catch (error) {
    return errorResponse(error);
  }
}
