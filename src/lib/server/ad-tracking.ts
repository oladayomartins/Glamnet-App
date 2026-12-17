import { prisma } from "./prisma";
import { hitRateLimit } from "./rate-limit";
import { isLive } from "./admin/core";
import { ukDay } from "@/lib/domain/ad-report";
import { AD_COUNT_WINDOWS } from "@/lib/domain/rate-limit";

export type AdCountKind = "impressions" | "clicks";

/**
 * Count a view or click of an ad: on the ad's lifetime total and on today's
 * row for its report. Returns the ad's link, or null when the ad is gone.
 *
 * Counted only while the ad is live (a page cached from last week can't add
 * to a finished campaign), and once per visitor per ad per window
 * (AD_COUNT_WINDOWS), so a looping carousel or a script calling the endpoint
 * can't inflate the numbers an advertiser is shown. `visitor` is a hash from
 * visitorId(); without one nothing is counted.
 */
export async function countAd(
  id: string,
  kind: AdCountKind,
  visitor: string | null,
  now = new Date(),
): Promise<{ linkUrl: string; counted: boolean } | null> {
  // Look the ad up first, so a made-up id costs one read and leaves no rows.
  const ad = await prisma.adPlacement.findUnique({
    where: { id },
    select: { linkUrl: true, isActive: true, startsAt: true, endsAt: true },
  });
  if (!ad) return null;
  if (!visitor || !isLive(ad, now)) return { linkUrl: ad.linkUrl, counted: false };

  const { allowed } = await hitRateLimit(`ad:${kind}:${id}:${visitor}`, AD_COUNT_WINDOWS[kind], now);
  if (!allowed) return { linkUrl: ad.linkUrl, counted: false };

  const day = ukDay(now);
  const counted = await prisma.$transaction([
    prisma.adPlacement.update({ where: { id }, data: { [kind]: { increment: 1 } }, select: { id: true } }),
    prisma.adDailyStat.upsert({
      where: { adId_day: { adId: id, day } },
      create: { adId: id, day, [kind]: 1 },
      update: { [kind]: { increment: 1 } },
    }),
  ]).then(() => true, (cause: { code?: string }) => {
    // P2025/P2003: deleted between the read and the count. Not worth an error.
    if (cause?.code === "P2025" || cause?.code === "P2003") return false;
    throw cause;
  });
  return { linkUrl: ad.linkUrl, counted };
}
