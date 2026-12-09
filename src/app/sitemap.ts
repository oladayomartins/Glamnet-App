import { HELP_ARTICLES } from "@/lib/domain/help-articles";
import { LISTED_VENDOR } from "@/lib/domain/vendor-setup";
import { citySlug } from "@/lib/domain/postcode";
import type { MetadataRoute } from "next";
import { prisma } from "@/lib/server/prisma";
import { listCities } from "@/lib/server/cities";
import { siteUrl } from "@/lib/site";
import { allPublishedPosts } from "@/lib/server/blog";

export const dynamic = "force-dynamic";

/**
 * Public pages only.
 *
 * Service searches are included because they are the pages a customer would
 * actually arrive on from a search engine — "knotless braids sheffield" should
 * land on results, not the homepage. Only services with an approved vendor
 * are listed, so a crawled page is never an empty result.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: base, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/search`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/salons`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/book`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/blog`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/how-it-works`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/become-a-vendor`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/install`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/sign-up`, lastModified: now, changeFrequency: "monthly", priority: 0.4 },
    { url: `${base}/support`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/support/contact`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    ...HELP_ARTICLES.map((article) => ({
      url: `${base}/support/${article.slug}`,
      lastModified: now,
      changeFrequency: "monthly" as const,
      priority: 0.4,
    })),
    ...["/terms", "/privacy", "/cookies", "/cancellations"].map((path) => ({
      url: `${base}${path}`,
      lastModified: now,
      changeFrequency: "yearly" as const,
      priority: 0.2,
    })),
  ];

  try {
    const [services, hubs, providers, posts] = await Promise.all([
      prisma.service.findMany({
        where: {
          isActive: true,
          providers: { some: { provider: { ...LISTED_VENDOR } } },
        },
        select: { name: true },
      }),
      // Only cities with a live vendor: an empty directory page is not worth indexing.
      prisma.hub.findMany({
        where: { providers: { some: { ...LISTED_VENDOR } } },
        select: { id: true, city: true },
      }),
      // Only vendors a customer can actually reach: the profile route 404s
      // for anyone pending, rejected or not taking work, and a sitemap full
      // of 404s is worse than a shorter one.
      prisma.provider.findMany({
        where: { ...LISTED_VENDOR, isAcceptingWork: true },
        select: { id: true, slug: true },
      }),
      allPublishedPosts().catch(() => []),
    ]);

    const serviceRoutes = services.map((service) => ({
      url: `${base}/search?q=${encodeURIComponent(service.name)}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    }));

    const cityRoutes = [...new Set([...(await listCities()).map((city) => city.name), ...hubs.map((hub) => hub.city)])].map((city) => ({
      url: `${base}/${citySlug(city)}/salons`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    }));

    // A vendor with a storefront is listed once, at /pro/:slug — the profile
    // page points its canonical there, so listing both would only split them.
    const providerRoutes = providers.map((provider) => ({
      url: provider.slug ? `${base}/pro/${provider.slug}` : `${base}/providers/${provider.id}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    }));

    const blogRoutes = posts
      .filter((post) => !post.noindex)
      .map((post) => ({
        url: `${base}/blog/${post.slug}`,
        lastModified: post.updatedAt,
        changeFrequency: "monthly" as const,
        priority: 0.7,
        ...(post.coverImageUrl ? { images: [post.coverImageUrl.startsWith("/") ? `${base}${post.coverImageUrl}` : post.coverImageUrl] } : {}),
      }));

    return [
      ...staticRoutes,
      ...serviceRoutes,
      ...cityRoutes,
      ...providerRoutes,
      ...blogRoutes,
    ];
  } catch {
    // A sitemap that 500s is worse than a short one: never let a database
    // blip take the whole route down.
    return staticRoutes;
  }
}
