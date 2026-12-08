import { allPublishedPosts } from "@/lib/server/blog";
import { SITE_NAME, siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

const escape = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** RSS 2.0 feed of published guides, for readers, aggregators and crawlers. */
export async function GET() {
  const base = siteUrl();
  const posts = (await allPublishedPosts().catch(() => [])).filter((post) => !post.noindex).slice(0, 50);

  const items = posts
    .map((post) => {
      const link = `${base}/blog/${post.slug}`;
      return `    <item>
      <title>${escape(post.title)}</title>
      <link>${link}</link>
      <guid isPermaLink="true">${link}</guid>
      <description>${escape(post.metaDescription || post.excerpt)}</description>
      <category>${escape(post.category)}</category>
      <pubDate>${post.publishedAt.toUTCString()}</pubDate>
    </item>`;
    })
    .join("\n");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${SITE_NAME} beauty guides</title>
    <link>${base}/blog</link>
    <atom:link href="${base}/blog/feed.xml" rel="self" type="application/rss+xml" />
    <description>Honest UK guides to Black and Asian hair and beauty: prices, timings and booking advice.</description>
    <language>en-GB</language>
${items}
  </channel>
</rss>
`;
  return new Response(xml, {
    headers: {
      "content-type": "application/rss+xml; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
