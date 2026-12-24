import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse } from "@/lib/api/respond";
import { requireApiRole } from "@/lib/auth/api-guard";
import { BookingError } from "@/lib/server/booking-service";
import { recordClientStep } from "@/lib/server/journey";
import { CLIENT_STEPS } from "@/lib/domain/journey";

const body = z.object({ step: z.enum(CLIENT_STEPS) });

/** POST /api/bookings/:id/journey — the client is on their way to the vendor, or there. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireApiRole(["CUSTOMER"]);
    if ("response" in auth) return auth.response;
    if (!auth.user.customerId) throw new BookingError("Booking not found.", "NOT_FOUND", 404);
    const { id } = await params;
    const { step } = body.parse(await request.json());
    await recordClientStep(id, auth.user.customerId, step);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
