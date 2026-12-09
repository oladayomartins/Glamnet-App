import type { NextConfig } from "next";

/**
 * The ImageKit delivery host is the only permitted remote image source.
 *
 * Deliberately not a wildcard: customers supply reference images, and a
 * permissive pattern would let a booking render an arbitrary remote URL —
 * a tracking pixel that fires for every provider and admin who opens it.
 */
function imageKitHostname(): string | null {
  const endpoint = process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT;
  if (!endpoint) return null;
  try {
    return new URL(endpoint).hostname;
  } catch {
    return null;
  }
}

const hostname = imageKitHostname();

/**
 * Crawlers that get page metadata (title, description, canonical, Open
 * Graph) blocking, in <head>, rather than streamed into the body.
 *
 * Next streams metadata for dynamic pages, which browsers and Google's
 * renderer handle — but AI crawlers read the raw HTML without running
 * JavaScript, and a canonical outside <head> is ignored. This is Next's own
 * default list plus Googlebot and the AI search and assistant crawlers.
 * Setting it replaces the default, so the default is repeated in full.
 */
const HTML_LIMITED_BOTS = new RegExp(
  [
    // Next.js defaults (next/dist/shared/lib/router/utils/html-bots).
    "[\\w-]+-Google|Google-[\\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare",
    "quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot",
    "LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight",
    // Search and AI crawlers that read raw HTML.
    "Googlebot|GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-SearchBot|Claude-User|anthropic-ai|PerplexityBot",
    "Perplexity-User|CCBot|DuckAssistBot|meta-externalagent|MistralAI-User|Amazonbot|YouBot|cohere-ai|Bytespider",
  ].join("|"),
  "i",
);

const nextConfig: NextConfig = {
  htmlLimitedBots: HTML_LIMITED_BOTS,
  // The service worker must never be cached, or a fix to it could take days
  // to reach phones.
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
  experimental: {
    // Client components import icons from the package root; without this the
    // bundler can pull the whole icon set into the page's JavaScript.
    optimizePackageImports: ["@phosphor-icons/react"],
  },
  images: {
    remotePatterns: hostname
      ? [{ protocol: "https", hostname, pathname: "/**" }]
      : [],
  },
};

export default nextConfig;
