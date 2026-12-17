import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse } from "@/lib/api/respond";
import { requireApiRole } from "@/lib/auth/api-guard";
import { BookingError } from "@/lib/server/booking-service";
import { chargeMinorOf } from "@/lib/domain/payment-rules";
import { VoucherError, claimVoucher, reverseVoucherClaim } from "@/lib/server/gift-vouchers";
import { prisma } from "@/lib/server/prisma";

const applySchema = z.object({ code: z.string().trim().min(3).max(40) });

/** The booking, confirmed to belong to this customer and still payable. */
async function payableBooking(bookingId: string, customerId: string) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      customerId: true,
      paymentStatus: true,
      totalInvoicePriceMinor: true,
      tipMinor: true,
      discountMinor: true,
    },
  });
  if (!booking || booking.customerId !== customerId) {
    throw new BookingError("Booking not found.", "NOT_FOUND", 404);
  }
  // Once the money is secured the amount is fixed; a voucher then would move
  // a charge that has already been authorised.
  if (booking.paymentStatus === "AUTHORISED" || booking.paymentStatus === "ESCROW_RELEASED") {
    throw new VoucherError("This booking is already paid for.", 409);
  }
  return booking;
}

/**
 * POST /api/bookings/:id/voucher — put a gift voucher towards this booking.
 *
 * Claims the value immediately rather than at payment time, so the amount the
 * card is then held for and the amount taken off the voucher cannot disagree.
 * If the customer walks away, cancelling the booking puts it back.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await requireApiRole(["CUSTOMER"]);
    if ("response" in auth) return auth.response;
    if (!auth.user.customerId) throw new BookingError("Booking not found.", "NOT_FOUND", 404);

    const { id } = await params;
    const { code } = applySchema.parse(await request.json());
    const booking = await payableBooking(id, auth.user.customerId);

    const claimed = await claimVoucher({
      code,
      bookingId: booking.id,
      chargeMinor: chargeMinorOf(booking),
    });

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
    const booking = await payableBooking(id, auth.user.customerId);
    const { restoredMinor } = await reverseVoucherClaim(booking.id);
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
