import { NextResponse } from "next/server";
import { countAd } from "@/lib/server/ad-tracking";
import { visitorId } from "@/lib/server/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/ads/:id/view — count one view of an ad that reached the screen.
 *
 * Sent by the ad itself (AdView) once it is mostly visible, so an ad hidden
 * on this device, or below a fold nobody scrolled past, is not counted.
 * Counted once per visitor per ad every few minutes, and only while the ad
 * is live (see countAd). Always 204: a lost count is not worth an error in a
 * visitor's console.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await countAd(id, "impressions", visitorId(request.headers, { withAgent: true }))
    .catch((cause) => console.error("[ads] view count failed", cause));
  return new NextResponse(null, { status: 204 });
}
