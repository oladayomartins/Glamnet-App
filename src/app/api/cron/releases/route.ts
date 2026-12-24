import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/respond";
import { isCronRequest, logCronRefusal, logCronRun } from "@/lib/api/cron-auth";
import { autoReleaseUnclaimedPayouts, closeExpiredDisputeWindows } from "@/lib/server/escrow";
import { endLeftoverRequests } from "@/lib/server/payment-flow";
import { releaseAbandonedCheckouts } from "@/lib/server/storefront";
import { checkVendorBalances } from "@/lib/server/vendor-payouts";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/releases — the hourly money job:
 *   - release completed jobs whose PIN was never given, 24 hours after the
 *     scheduled end, unless the client has reported a problem (policy §4.3);
 *   - mark every booking past its dispute window closed_uncontestable;
 *   - end requests left over from the retired request-to-many flow and
 *     release their card holds, so none sits on a card for a day;
 *   - release times held by checkouts that were never paid for;
 *   - alert GLAMNET to any vendor whose Stripe balance is below zero, which
 *     GLAMNET covers until Stripe's debit from their bank succeeds.
 *
 * Hourly so a vendor is paid within the hour the 24 hours end, rather than
 * at the next daily run. Opening the booking page or the vendor's dashboard
 * still releases what is due straight away. Every step is idempotent, so a
 * repeated or overlapping run does nothing twice. The dispute lockout itself
 * doesn't depend on this job — pages and the dispute API check the timestamps
 * directly — so a missed run only delays the stored status, never the rule.
 */
export async function GET(request: Request) {
  const startedAt = Date.now();
  try {
    if (!isCronRequest(request)) {
      logCronRefusal(request, "releases");
      return NextResponse.json(
        { error: { code: "UNAUTHENTICATED", message: "Not allowed." } },
        { status: 401 },
      );
    }
    const autoReleased = await autoReleaseUnclaimedPayouts();
    const closed = await closeExpiredDisputeWindows();
    const leftoverRequestsEnded = await endLeftoverRequests();
    // On its own: a failure here must not stop the money checks after it.
    const checkoutsReleased = await releaseAbandonedCheckouts(null).catch((error) => {
      console.error("[cron releases] could not release unpaid checkouts", error);
      return 0;
    });
    const balances = await checkVendorBalances();
    logCronRun("releases", startedAt, { autoReleased, closed, leftoverRequestsEnded, checkoutsReleased, balances });
    return NextResponse.json({ autoReleased, closed, leftoverRequestsEnded, checkoutsReleased, balances });
  } catch (error) {
    console.error(`[cron releases] failed after ${Date.now() - startedAt}ms`, error);
    return errorResponse(error);
  }
}
