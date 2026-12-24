import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/prisma";
import { PAID_BOOKING } from "@/lib/domain/booking-payment";
import { errorResponse } from "@/lib/api/respond";
import { requireApiRole } from "@/lib/auth/api-guard";

/** Filters offered on the admin booking list (spec §10). */
const FILTERS = [
  "ALL",
  "NORMAL",
  "EMERGENCY",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
  "DISPUTED",
] as const;

type Filter = (typeof FILTERS)[number];

function whereFor(filter: Filter) {
  switch (filter) {
    case "NORMAL":
    case "EMERGENCY":
      return { bookingType: filter };
    case "CONFIRMED":
    case "COMPLETED":
    case "CANCELLED":
    case "NO_SHOW":
      return { status: filter };
    case "DISPUTED":
      // As the admin bookings page: a payment dispute can sit on a booking
      // whose lifecycle status is still COMPLETED or CANCELLED.
      return { OR: [{ status: "DISPUTED" }, { settlementStatus: "DISPUTED" }] };
    default:
      return {};
  }
}

/** GET /api/admin/bookings?filter=ALL|NORMAL|EMERGENCY|CONFIRMED|… */
export async function GET(request: Request) {
  try {
    // The booking ledger exposes customer addresses and prices.
    const auth = await requireApiRole(["ADMIN"]);
    if ("response" in auth) return auth.response;

    const raw = new URL(request.url).searchParams.get("filter") ?? "ALL";
    const filter = (FILTERS as readonly string[]).includes(raw)
      ? (raw as Filter)
      : "ALL";

    const bookings = await prisma.booking.findMany({
      where: { AND: [whereFor(filter), PAID_BOOKING] },
      orderBy: { bookingCreatedAt: "desc" },
      take: 200,
      include: {
        items: true,
        customer: { select: { name: true } },
        provider: { select: { name: true } },
        hub: { select: { sector: true } },
      },
    });

    return NextResponse.json({ filter, filters: FILTERS, bookings });
  } catch (error) {
    return errorResponse(error);
  }
}
