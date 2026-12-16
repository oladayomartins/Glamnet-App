import { NextResponse } from "next/server";
import { countAd } from "@/lib/server/ad-tracking";
import { visitorId } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

/**
 * GET /api/ads/:id/click — count a click and forward to the ad's link.
 *
 * The destination comes from the database, never the query string, so this
 * cannot be used as an open redirect. A visitor's repeat clicks within the
 * hour, and clicks on an ad no longer live, still forward but aren't counted.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const home = new URL("/", request.url);
  try {
    const ad = await countAd(id, "clicks", visitorId(request.headers, { withAgent: true }));
    if (!ad?.linkUrl) return NextResponse.redirect(home, 303);
    return NextResponse.redirect(new URL(ad.linkUrl, request.url), 303);
  } catch (cause) {
    console.error("[ads] click count failed", cause);
    return NextResponse.redirect(home, 303);
  }
}
