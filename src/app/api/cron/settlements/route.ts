import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/respond";
import { isCronRequest, logCronRefusal, logCronRun } from "@/lib/api/cron-auth";
import { runPaymentSweep } from "@/lib/server/payment-flow";
import { sendCancellationReminders } from "@/lib/server/cancellations";
import { retryHeldPayouts } from "@/lib/server/held-payouts";
import { sendSetupReminders } from "@/lib/server/setup-reminders";
import { payOutDueBookings } from "@/lib/server/vendor-payouts";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/settlements — the daily money job:
 *   - hold saved cards for bookings now within five days;
 *   - cancel bookings still without a card a day before;
 *   - end requests left over from the retired request-to-many flow,
 *     releasing their holds;
 *   - remind customers the day before free cancellation ends;
 *   - retry payouts still held for listed vendors (a refused transfer, a
 *     dispute since ruled, or a bank that started working unnoticed);
 *   - remind vendors who aren't fully set up of their setup percentage and what's left;
 *   - pay out to vendors' banks the bookings whose refund window has closed
 *     and that pass the pre-payout checks (lib/server/vendor-payouts.ts).
 *
 * Automatic releases and closing dispute windows run hourly instead, from
 * /api/cron/releases, so a vendor is paid within the hour the 24 hours end.
 *
 * Run by Vercel Cron (vercel.json), which sends `Authorization: Bearer
 * $CRON_SECRET`. Without CRON_SECRET set the route refuses everything rather
 * than running open to the internet.
 */
export async function GET(request: Request) {
  const startedAt = Date.now();
  try {
    if (!isCronRequest(request)) {
      logCronRefusal(request, "settlements");
      return NextResponse.json(
        { error: { code: "UNAUTHENTICATED", message: "Not allowed." } },
        { status: 401 },
      );
    }
    const payments = await runPaymentSweep();
    const reminders = await sendCancellationReminders();
    const heldPayouts = await retryHeldPayouts();
    const setupReminders = await sendSetupReminders();
    const vendorPayouts = await payOutDueBookings();
    logCronRun("settlements", startedAt, { payments, reminders, heldPayouts, setupReminders, vendorPayouts });
    return NextResponse.json({ payments, reminders, heldPayouts, setupReminders, vendorPayouts });
  } catch (error) {
    console.error(`[cron settlements] failed after ${Date.now() - startedAt}ms`, error);
    return errorResponse(error);
  }
}
