import type { Metadata } from "next";
import Link from "next/link";
import { Article } from "@phosphor-icons/react/dist/ssr";
import { BlogCard } from "@/components/blog-card";
import { EmptyState } from "@/components/ui";
import { JsonLd, absoluteUrl, breadcrumbLd, organizationId } from "@/components/json-ld";
import { BLOG_CATEGORIES } from "@/lib/domain/blog";
import { slugify } from "@/lib/domain/markdown";
import { listPostCards, liveCategories } from "@/lib/server/blog";
import { SITE_NAME } from "@/lib/site";

export const dynamic = "force-dynamic";

const TITLE = "Beauty guides, prices & booking advice";
const DESCRIPTION =
  "Honest UK guides to Black and Asian hair and beauty: what knotless braids, silk presses, bridal makeup and nails really cost, how long they take, and how to book the right specialist near you.";

type Search = Promise<{ category?: string }>;

function categoryFromSlug(slug: string | undefined): string | null {
  if (!slug) return null;
  return BLOG_CATEGORIES.find((category) => slugify(category) === slug) ?? null;
}

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const category = categoryFromSlug((await searchParams).category);
  const path = category ? `/blog?category=${slugify(category)}` : "/blog";
  return {
    title: category ? `${category} — beauty guides` : TITLE,
    description: DESCRIPTION,
    alternates: { canonical: path, types: { "application/rss+xml": "/blog/feed.xml" } },
    openGraph: { type: "website", title: `${TITLE} · ${SITE_NAME}`, description: DESCRIPTION, url: path },
  };
}

/** The blog index, optionally narrowed to one category. */
export default async function BlogIndexPage({ searchParams }: { searchParams: Search }) {
  const category = categoryFromSlug((await searchParams).category);
  const [posts, categories] = await Promise.all([
    listPostCards({ category: category ?? undefined }).catch(() => []),
    liveCategories().catch(() => [] as string[]),
  ]);

  const blogLd = {
    "@context": "https://schema.org",
    "@type": "Blog",
    "@id": `${absoluteUrl("/blog")}#blog`,
    name: `${SITE_NAME} beauty guides`,
    description: DESCRIPTION,
    url: absoluteUrl("/blog"),
    inLanguage: "en-GB",
    publisher: { "@id": organizationId() },
    blogPost: posts.slice(0, 30).map((post) => ({
      "@type": "BlogPosting",
      headline: post.title,
      url: absoluteUrl(`/blog/${post.slug}`),
      datePublished: post.publishedAt.toISOString(),
      dateModified: post.updatedAt.toISOString(),
      articleSection: post.category,
    })),
  };

  return (
    <div data-page-width="wide" className="space-y-8 pb-12">
      <JsonLd data={blogLd} />
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Guides", path: "/blog" },
          ...(category ? [{ name: category, path: `/blog?category=${slugify(category)}` }] : []),
        ])}
      />

      <header className="max-w-2xl pt-2">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-muted">The GLAMNET guides</p>
        <h1 className="mt-2 font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">
          {category ?? TITLE}
        </h1>
        <p className="mt-4 text-base text-ink-muted sm:text-[17px]">{DESCRIPTION}</p>
      </header>

      {categories.length > 1 ? (
        <nav aria-label="Guide categories" className="rail -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <Link
            href="/blog"
            aria-current={category ? undefined : "page"}
            className={`inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-semibold transition duration-[180ms] ease-glam ${
              category ? "bg-sunken text-ink hover:bg-line" : "bg-cta text-on-cta"
            }`}
          >
            All guides
          </Link>
          {BLOG_CATEGORIES.filter((entry) => categories.includes(entry)).map((entry) => (
            <Link
              key={entry}
              href={`/blog?category=${slugify(entry)}`}
              aria-current={entry === category ? "page" : undefined}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-semibold transition duration-[180ms] ease-glam ${
                entry === category ? "bg-cta text-on-cta" : "bg-sunken text-ink hover:bg-line"
              }`}
            >
              {entry}
            </Link>
          ))}
        </nav>
      ) : null}

      {posts.length === 0 ? (
        <EmptyState icon={<Article size={24} weight="light" />}>No guides here yet. Check back soon.</EmptyState>
      ) : (
        <ul className="grid gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {posts.map((post, index) => (
            // The newest guide leads, laid out wide across the row.
            <li key={post.slug} className={index === 0 ? "sm:col-span-2 lg:col-span-3" : undefined}>
              <BlogCard post={post} priority={index < 3} featured={index === 0} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
