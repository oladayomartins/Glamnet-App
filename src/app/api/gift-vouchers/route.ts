import { NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse } from "@/lib/api/respond";
import { VOUCHER_MESSAGE_MAX } from "@/lib/domain/gift-voucher";
import { VoucherError, startVoucherPurchase } from "@/lib/server/gift-vouchers";

/**
 * POST /api/gift-vouchers — start buying a gift voucher.
 *
 * Open to anyone: a voucher is bought for someone else, often by someone who
 * has never used GLAMNET, so requiring an account would cost the sale. The
 * amount is checked here and again in the domain rules, because this is a
 * figure the client sends and the charge is made from it.
 */
const purchaseInput = z.object({
  amountMinor: z.number().int().positive(),
  recipientName: z.string().trim().min(1).max(80),
  recipientEmail: z.string().trim().min(3).max(200),
  purchaserName: z.string().trim().min(1).max(80),
  purchaserEmail: z.string().trim().min(3).max(200),
  message: z.string().max(VOUCHER_MESSAGE_MAX).default(""),
});

export async function POST(request: Request) {
  try {
    const input = purchaseInput.parse(await request.json());
    const started = await startVoucherPurchase(input);
    return NextResponse.json(started);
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
