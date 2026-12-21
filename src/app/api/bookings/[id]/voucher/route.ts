import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse } from "@/lib/api/respond";
import { requireApiRole } from "@/lib/auth/api-guard";
import { BookingError } from "@/lib/server/booking-service";
import {
  VoucherError,
  applyVoucherToBooking,
  removeVoucherFromBooking,
} from "@/lib/server/gift-vouchers";

const applySchema = z.object({ code: z.string().trim().min(3).max(40) });

/**
 * POST /api/bookings/:id/voucher — put a gift voucher towards this booking.
 *
 * Claims the value immediately rather than at payment time, so the amount the
 * card is then held for and the amount taken off the voucher cannot disagree.
 * If the customer walks away, cancelling the booking puts it back. Only on a
 * live booking whose card isn't held yet; a hold left part-way is let go, and
 * the checkout starts a fresh one for what is left to pay.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireApiRole(["CUSTOMER"]);
    if ("response" in auth) return auth.response;
    if (!auth.user.customerId) throw new BookingError("Booking not found.", "NOT_FOUND", 404);

    const { id } = await params;
    const { code } = applySchema.parse(await request.json());
    const claimed = await applyVoucherToBooking({ bookingId: id, code, customerId: auth.user.customerId });

    return NextResponse.json({
      code: claimed.code,
      appliedMinor: claimed.appliedMinor,
      cardChargeMinor: claimed.cardChargeMinor,
      fullyCovered: claimed.fullyCovered,
    });
  } catch (error) {
    if (error instanceof VoucherError) {
      return NextResponse.json(
        { error: { code: "VOUCHER", message: error.message } },
        { status: error.status },
      );
    }
    return errorResponse(error);
  }
}

/** DELETE — take the voucher back off, before the card is taken. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireApiRole(["CUSTOMER"]);
    if ("response" in auth) return auth.response;
    if (!auth.user.customerId) throw new BookingError("Booking not found.", "NOT_FOUND", 404);

    const { id } = await params;
    const { restoredMinor } = await removeVoucherFromBooking({ bookingId: id, customerId: auth.user.customerId });
    return NextResponse.json({ restoredMinor });
  } catch (error) {
    if (error instanceof VoucherError) {
      return NextResponse.json(
        { error: { code: "VOUCHER", message: error.message } },
        { status: error.status },
      );
    }
    return errorResponse(error);
  }
}
