import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/respond";
import { requireApiRole } from "@/lib/auth/api-guard";
import { activeAppointments } from "@/lib/server/active-appointments";

export const dynamic = "force-dynamic";

/**
 * GET /api/bookings/active — the signed-in customer's appointments happening
 * now, for the popup on every page. Customers only: it carries their PIN.
 */
export async function GET() {
  try {
    const auth = await requireApiRole(["CUSTOMER"]);
    if ("response" in auth) return auth.response;
    const appointments = auth.user.customerId ? await activeAppointments(auth.user.customerId) : [];
    return NextResponse.json({ appointments }, { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
