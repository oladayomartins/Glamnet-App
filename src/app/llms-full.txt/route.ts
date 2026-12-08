import { llmsFull } from "@/lib/server/llms";

export const dynamic = "force-dynamic";

/** Plain Markdown for AI assistants and answer engines (llmstxt.org). */
export async function GET() {
  return new Response(await llmsFull(), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
