import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse } from "@/lib/api/respond";
import { requireApiRole } from "@/lib/auth/api-guard";
import { BookingError } from "@/lib/server/booking-service";
import { startTip } from "@/lib/server/tips";
import { MAX_TIP_MINOR } from "@/lib/domain/settlement";

const tipSchema = z.object({ amountMinor: z.number().int().min(100).max(MAX_TIP_MINOR) });

/**
 * POST /api/bookings/:id/tip — a tip after the job, offered with the review.
 * Returns the client secret for the page's card form (null when payments are
 * simulated and it is already paid); the tip is recorded once Stripe says
 * it's paid, never on the browser's word.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const auth = await requireApiRole(["CUSTOMER"]);
    if ("response" in auth) return auth.response;
    if (!auth.user.customerId) throw new BookingError("Booking not found.", "NOT_FOUND", 404);
    const { id } = await params;
    const { amountMinor } = tipSchema.parse(await request.json());
    const tip = await startTip(id, auth.user.customerId, amountMinor);
    return NextResponse.json(tip);
  } catch (error) {
    return errorResponse(error);
  }
}
