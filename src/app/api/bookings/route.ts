import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { PAID_BOOKING } from "@/lib/domain/booking-payment";
import { errorResponse } from "@/lib/api/respond";
import { requireApiRole } from "@/lib/auth/api-guard";
import { forVendor, withoutPin } from "@/lib/api/redact";

/**
 * GET /api/bookings?customerId=…&type=…&status=…
 *
 * Scoped to the caller: a customer sees their own bookings, a vendor their
 * own jobs, an admin everything. It used to answer anyone, which exposed
 * every customer's bookings to the open internet.
 */
export async function GET(request: Request) {
  try {
    const auth = await requireApiRole(["CUSTOMER", "PROVIDER", "ADMIN"]);
    if ("response" in auth) return auth.response;
    const { user } = auth;

    const params = new URL(request.url).searchParams;
    const customerId =
      user.role === "CUSTOMER" ? (user.customerId ?? "none") : params.get("customerId");
    const bookingType = params.get("type");
    const status = params.get("status");

    const bookings = await prisma.booking.findMany({
      where: {
        ...PAID_BOOKING,
        ...(user.role === "PROVIDER" ? { providerId: user.providerId ?? "none" } : {}),
        ...(customerId ? { customerId } : {}),
        ...(bookingType ? { bookingType } : {}),
        ...(status ? { status } : {}),
      },
      orderBy: { appointmentStartAt: "desc" },
      include: { items: true, provider: { select: { id: true, name: true } }, hub: true },
      take: 100,
    });

    return NextResponse.json({
      bookings:
        user.role === "CUSTOMER"
          ? bookings
          : user.role === "ADMIN"
            ? bookings.map(withoutPin)
            : bookings.map((booking) => forVendor(booking, user.providerId)),
    });
  } catch (error) {
    return errorResponse(error);
  }
}
