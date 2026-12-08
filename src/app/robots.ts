import type { MetadataRoute } from "next";
import { isProductionSite, siteUrl } from "@/lib/site";

/**
 * Preview deployments are excluded from search entirely.
 *
 * Without this every preview URL competes with the real site for the same
 * content, which splits ranking and can surface a half-finished build to
 * customers.
 */
export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();

  if (!isProductionSite()) {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }

  // Signed-in and transactional surfaces: nothing here is useful in search,
  // and some of it is personal.
  const disallow = [
    "/account",
    "/admin",
    "/admin/",
    "/provider",
    "/provider/",
    "/bookings/",
    "/api/",
    "/auth/",
    // The booking flow past the postcode step needs an account, so a
    // crawler only ever reaches a sign-in redirect there.
    "/book/",
    "/ad-report/",
    "/unsubscribe",
    "/suspended",
    "/forbidden",
  ];

  return {
    rules: [
      { userAgent: "*", allow: "/", disallow },
      // Named explicitly so the intent is on the record: AI search and
      // assistant crawlers are welcome on every public page. Being cited in
      // ChatGPT, Claude, Perplexity, Gemini and Copilot answers is a
      // discovery channel in its own right. A crawler that matches a named
      // group ignores "*", so the same private paths are repeated here.
      {
        userAgent: [
          "GPTBot",
          "OAI-SearchBot",
          "ChatGPT-User",
          "ClaudeBot",
          "Claude-SearchBot",
          "Claude-User",
          "anthropic-ai",
          "PerplexityBot",
          "Perplexity-User",
          "Google-Extended",
          "Applebot",
          "Applebot-Extended",
          "Bingbot",
          "DuckAssistBot",
          "meta-externalagent",
          "MistralAI-User",
          "CCBot",
        ],
        allow: ["/", "/llms.txt", "/llms-full.txt"],
        disallow,
      },
    ],
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
