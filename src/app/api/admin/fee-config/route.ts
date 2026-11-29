import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/respond";
import { feeConfigSchema } from "@/lib/api/schemas";
import { requireApiRole } from "@/lib/auth/api-guard";
import {
  cancelScheduledFeeChange,
  feeConfigHistory,
  getFeeConfig,
  getScheduledFeeChange,
  publishFeeRates,
} from "@/lib/server/fee-config";

export const dynamic = "force-dynamic";

/** GET /api/admin/fee-config — the commission and fee rates in force, and recent changes. */
export async function GET() {
  try {
    const auth = await requireApiRole(["ADMIN"]);
    if ("response" in auth) return auth.response;
    const [current, scheduled, history] = await Promise.all([getFeeConfig(), getScheduledFeeChange(), feeConfigHistory()]);
    return NextResponse.json({ current, scheduled, history });
  } catch (error) {
    return errorResponse(error);
  }
}

/**
 * POST /api/admin/fee-config — publish new commission and fee rates.
 *
 * Append-only: a new row is added and applies to bookings made from now on —
 * or, for a rise in what vendors pay, from 30 days out at the earliest, with
 * every vendor emailed (policy §4.2). Bookings already made keep the rates
 * they were made under. Admin only, and every change is written to the
 * audit log.
 */
export async function POST(request: Request) {
  try {
    const auth = await requireApiRole(["ADMIN"]);
    if ("response" in auth) return auth.response;
    const { note, effectiveFrom, ...rates } = feeConfigSchema.parse(await request.json());
    const config = await publishFeeRates(rates, auth.user.email, note, {
      effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : undefined,
    });
    return NextResponse.json({ config }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

/** DELETE /api/admin/fee-config — cancel the scheduled change before it starts. */
export async function DELETE() {
  try {
    const auth = await requireApiRole(["ADMIN"]);
    if ("response" in auth) return auth.response;
    await cancelScheduledFeeChange(auth.user.email);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
