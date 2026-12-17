import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/respond";
import { isCronRequest } from "@/lib/api/cron-auth";
import { runPaymentSweep } from "@/lib/server/payment-flow";
import { sendCancellationReminders } from "@/lib/server/cancellations";
import { retryHeldPayouts } from "@/lib/server/held-payouts";
import { sendSetupReminders } from "@/lib/server/setup-reminders";
import { pruneRateLimits } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/settlements — the daily money job:
 *   - hold saved cards for bookings now within five days;
 *   - cancel bookings still without a card a day before;
 *   - release holds on abandoned checkouts and unanswered broadcasts;
 *   - remind customers the day before free cancellation ends;
 *   - retry payouts still held for verified vendors (a refused transfer, a
 *     dispute since ruled, or a bank that started working unnoticed);
 *   - remind unverified vendors of their setup percentage and what's left;
 *   - delete rate-limit counters past every window.
 *
 * Automatic releases and closing dispute windows run hourly instead, from
 * /api/cron/releases, so a vendor is paid within the hour the 24 hours end.
 *
 * Run by Vercel Cron (vercel.json), which sends `Authorization: Bearer
 * $CRON_SECRET`. Without CRON_SECRET set the route refuses everything rather
 * than running open to the internet.
 */
export async function GET(request: Request) {
  try {
    if (!isCronRequest(request)) {
      return NextResponse.json(
        { error: { code: "UNAUTHENTICATED", message: "Not allowed." } },
        { status: 401 },
      );
    }
    const payments = await runPaymentSweep();
    const reminders = await sendCancellationReminders();
    const heldPayouts = await retryHeldPayouts();
    const setupReminders = await sendSetupReminders();
    const rateLimitRowsPruned = await pruneRateLimits();
    return NextResponse.json({ payments, reminders, heldPayouts, setupReminders, rateLimitRowsPruned });
  } catch (error) {
    return errorResponse(error);
  }
}
