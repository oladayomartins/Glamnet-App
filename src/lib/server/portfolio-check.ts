import { prisma } from "./prisma";
import { meetsPortfolioCheck } from "@/lib/domain/vendor-setup";

/**
 * Keep a vendor's "Portfolio checked" tier (Provider.portfolioCheckedAt) in
 * step with what earns it: 4+ own-work photos, a linked Instagram or TikTok,
 * and a bank verified by Stripe. Call after any save that can change one of
 * those. Stored rather than worked out on every read so the directory, search
 * and storefront can show the badge without counting photos per vendor.
 *
 * Safe to call any time; never throws, since a badge is never worth failing
 * the save that triggered it.
 */
export async function syncPortfolioCheck(providerId: string): Promise<boolean> {
  try {
    const provider = await prisma.provider.findUnique({
      where: { id: providerId },
      select: {
        portfolioCheckedAt: true,
        instagramHandle: true,
        tiktokHandle: true,
        payoutsEnabled: true,
        _count: { select: { lookbook: true } },
      },
    });
    if (!provider) return false;
    const meets = meetsPortfolioCheck({
      lookbookCount: provider._count.lookbook,
      instagramHandle: provider.instagramHandle,
      tiktokHandle: provider.tiktokHandle,
      payoutsEnabled: provider.payoutsEnabled,
    });
    if (meets !== (provider.portfolioCheckedAt !== null)) {
      await prisma.provider.update({
        where: { id: providerId },
        data: { portfolioCheckedAt: meets ? new Date() : null },
      });
    }
    return meets;
  } catch (error) {
    console.error(`syncPortfolioCheck: vendor ${providerId}`, error);
    return false;
  }
}
