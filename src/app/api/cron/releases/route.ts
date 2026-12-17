import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/respond";
import { isCronRequest, logCronRefusal, logCronRun } from "@/lib/api/cron-auth";
import { autoReleaseUnclaimedPayouts, closeExpiredDisputeWindows } from "@/lib/server/escrow";

export const dynamic = "force-dynamic";

/**
 * GET /api/cron/releases — the hourly money job:
 *   - release completed jobs whose PIN was never given, 24 hours after the
 *     scheduled end, unless the client has reported a problem (policy §4.3);
 *   - mark every booking past its dispute window closed_uncontestable.
 *
 * Hourly so a vendor is paid within the hour the 24 hours end, rather than
 * at the next daily run. Opening the booking page or the vendor's dashboard
 * still releases what is due straight away. Both steps are idempotent, so a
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
    logCronRun("releases", startedAt, { autoReleased, closed });
    return NextResponse.json({ autoReleased, closed });
  } catch (error) {
    console.error(`[cron releases] failed after ${Date.now() - startedAt}ms`, error);
    return errorResponse(error);
  }
}
