import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Lightbulb } from "@phosphor-icons/react/dist/ssr";
import { BlogCard, formatPostDate } from "@/components/blog-card";
import { BlogCover } from "@/components/blog-cover";
import { JsonLd, absoluteUrl, breadcrumbLd, faqLd, organizationId } from "@/components/json-ld";
import { Markdown } from "@/components/markdown";
import { analyseBody, isBundledCover, takeawayLines } from "@/lib/domain/blog";
import { slugify } from "@/lib/domain/markdown";
import { isTrustedImageUrl } from "@/lib/imagekit";
import { getPublishedPost, relatedPosts } from "@/lib/server/blog";
import { SITE_NAME } from "@/lib/site";

export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPublishedPost(slug).catch(() => null);
  if (!post) return { title: "Guide not found", robots: { index: false } };

  const title = post.metaTitle || post.title;
  const description = post.metaDescription || post.excerpt;
  const path = `/blog/${post.slug}`;
  return {
    // `absolute` so the SEO title is used exactly as written, without the
    // site-wide " · GLAMNET" suffix pushing it past the cut-off.
    title: { absolute: title },
    description,
    keywords: [post.focusKeyword, ...post.tags].filter(Boolean),
    authors: [{ name: post.authorName }],
    category: post.category,
    alternates: { canonical: path, types: { "application/rss+xml": "/blog/feed.xml" } },
    openGraph: {
      type: "article",
      title,
      description,
      url: path,
      siteName: SITE_NAME,
      locale: "en_GB",
      publishedTime: post.publishedAt.toISOString(),
      modifiedTime: post.updatedAt.toISOString(),
      section: post.category,
      tags: post.tags,
      authors: [post.authorName],
    },
    twitter: { card: "summary_large_image", title, description },
    ...(post.noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

/** One guide: the answer first, then the detail, the FAQs and what to read next. */
export default async function BlogPostPage({ params }: { params: Params }) {
  const { slug } = await params;
  const post = await getPublishedPost(slug);
  if (!post) notFound();

  const { blocks, words, minutes, headings } = analyseBody(post.body);
  const toc = headings.filter((heading) => heading.level === 2);
  const takeaways = takeawayLines(post.summary);
  const related = await relatedPosts(post).catch(() => []);
  const url = absoluteUrl(`/blog/${post.slug}`);
  const updated = post.updatedAt.getTime() - post.publishedAt.getTime() > 24 * 60 * 60 * 1000;
  const ctaHref = post.ctaUrl || "/salons";
  const ctaLabel = post.ctaLabel || "Find a vendor near you";
  const image =
    post.coverImageUrl && isTrustedImageUrl(post.coverImageUrl)
      ? post.coverImageUrl
      : post.coverImageUrl && isBundledCover(post.coverImageUrl)
        ? absoluteUrl(post.coverImageUrl)
        : absoluteUrl(`/blog/${post.slug}/opengraph-image`);

  const articleLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "@id": `${url}#article`,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    url,
    headline: post.title,
    description: post.metaDescription || post.excerpt,
    abstract: takeaways.length > 0 ? takeaways.join(" ") : undefined,
    image: [image],
    datePublished: post.publishedAt.toISOString(),
    dateModified: post.updatedAt.toISOString(),
    author:
      post.authorName === "GLAMNET Editorial Team"
        ? { "@id": organizationId(), "@type": "Organization", name: SITE_NAME }
        : { "@type": "Person", name: post.authorName },
    publisher: { "@id": organizationId() },
    isPartOf: { "@id": `${absoluteUrl("/blog")}#blog` },
    articleSection: post.category,
    keywords: [post.focusKeyword, ...post.tags].filter(Boolean).join(", "),
    wordCount: words,
    timeRequired: `PT${minutes}M`,
    inLanguage: "en-GB",
    speakable: { "@type": "SpeakableSpecification", cssSelector: ["#key-takeaways", "h1"] },
  };

  return (
    <div data-page-width="wide" className="space-y-10 pb-12">
      <JsonLd data={articleLd} />
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Guides", path: "/blog" },
          { name: post.category, path: `/blog?category=${slugify(post.category)}` },
          { name: post.title, path: `/blog/${post.slug}` },
        ])}
      />
      {post.faqs.length > 0 ? <JsonLd data={faqLd(post.faqs)!} /> : null}

      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <ol className="flex flex-wrap items-center gap-1.5">
          <li>
            <Link href="/blog" className="inline-flex min-h-11 items-center gap-1.5 hover:text-ink">
              <ArrowLeft size={14} aria-hidden /> Guides
            </Link>
          </li>
          <li aria-hidden>/</li>
          <li>
            <Link href={`/blog?category=${slugify(post.category)}`} className="hover:text-ink">
              {post.category}
            </Link>
          </li>
        </ol>
      </nav>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <article className="min-w-0 max-w-2xl">
          <header>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent-700">{post.category}</p>
            <h1 className="mt-2 font-display text-3xl font-bold leading-tight tracking-[-0.03em] text-ink sm:text-4xl">{post.title}</h1>
            {post.excerpt ? <p className="mt-3 text-[18px] leading-relaxed text-ink-muted">{post.excerpt}</p> : null}
            <p className="mt-4 text-sm text-ink-muted">
              By <span className="font-semibold text-ink">{post.authorName}</span> ·{" "}
              <time dateTime={post.publishedAt.toISOString()}>{formatPostDate(post.publishedAt)}</time>
              {updated ? (
                <>
                  {" "}
                  · Updated <time dateTime={post.updatedAt.toISOString()}>{formatPostDate(post.updatedAt)}</time>
                </>
              ) : null}{" "}
              · {minutes} min read
            </p>
          </header>

          {post.coverImageUrl ? (
            <BlogCover
              src={post.coverImageUrl}
              alt={post.coverImageAlt || post.title}
              width={1200}
              height={630}
              sizes="(max-width: 768px) 100vw, 672px"
              className="mt-6 block aspect-[1200/630] w-full rounded-glam-lg object-cover"
              priority
            />
          ) : null}

          {takeaways.length > 0 ? (
            <section id="key-takeaways" aria-labelledby="takeaways-heading" className="mt-8 rounded-glam-lg border border-accent-500/40 bg-sunken p-5">
              <h2 id="takeaways-heading" className="flex items-center gap-2 font-display text-lg font-semibold text-ink">
                <Lightbulb size={18} weight="fill" className="text-accent-500" aria-hidden /> Key takeaways
              </h2>
              <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15px] text-ink marker:text-accent-500">
                {takeaways.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {toc.length >= 3 ? (
            <nav aria-label="In this guide" className="mt-8 lg:hidden">
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">In this guide</h2>
              <ol className="mt-2 space-y-1.5 text-sm">
                {toc.map((heading) => (
                  <li key={heading.id}>
                    <a href={`#${heading.id}`} className="text-accent-700 hover:underline">
                      {heading.text}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}

          <div className="mt-8">
            <Markdown blocks={blocks} />
          </div>

          {post.faqs.length > 0 ? (
            <section aria-labelledby="faq-heading" className="mt-12">
              <h2 id="faq-heading" className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">
                Frequently asked questions
              </h2>
              <div className="mt-4 divide-y divide-line rounded-glam-lg border border-line bg-surface">
                {post.faqs.map((faq, index) => (
                  <details key={faq.question} className="group p-5" open={index === 0}>
                    <summary className="flex cursor-pointer list-none items-start justify-between gap-3 font-semibold text-ink">
                      <h3 className="text-[16px]">{faq.question}</h3>
                      <span aria-hidden className="mt-0.5 text-accent-700 transition group-open:rotate-45">+</span>
                    </summary>
                    <p className="mt-2.5 text-[15px] leading-relaxed text-ink-muted">{faq.answer}</p>
                  </details>
                ))}
              </div>
            </section>
          ) : null}

          <aside className="mt-12 rounded-glam-lg border border-accent-500/40 bg-[radial-gradient(80%_120%_at_0%_0%,color-mix(in_oklab,var(--glam-gold)_18%,transparent),transparent_70%)] bg-surface p-6 sm:p-8">
            <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">Book a verified specialist on GLAMNET</h2>
            <p className="mt-2 max-w-lg text-[15px] text-ink-muted">
              Compare vendors who specialise in Black and Asian hair and beauty, see real availability and the full price upfront, and pay only
              when you&rsquo;re happy with the result.
            </p>
            <Link
              href={ctaHref}
              className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-metal px-6 text-sm font-bold text-metal-ink transition active:scale-[0.98]"
            >
              {ctaLabel} <ArrowRight size={15} weight="bold" aria-hidden />
            </Link>
          </aside>

          {post.tags.length > 0 ? (
            <ul aria-label="Tags" className="mt-8 flex flex-wrap gap-2">
              {post.tags.map((tag) => (
                <li key={tag} className="rounded-full bg-sunken px-3 py-1 text-xs text-ink-muted">
                  {tag}
                </li>
              ))}
            </ul>
          ) : null}
        </article>

        {toc.length >= 3 ? (
          <aside className="hidden lg:block">
            <nav aria-label="In this guide" className="sticky top-24">
              <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">In this guide</h2>
              <ol className="mt-3 space-y-2 border-l border-line pl-4 text-sm">
                {toc.map((heading) => (
                  <li key={heading.id}>
                    <a href={`#${heading.id}`} className="text-ink-muted hover:text-accent-700">
                      {heading.text}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          </aside>
        ) : null}
      </div>

      {related.length > 0 ? (
        <section aria-labelledby="related-heading">
          <h2 id="related-heading" className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">
            Keep reading
          </h2>
          <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((entry) => (
              <li key={entry.slug}>
                <BlogCard post={entry} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
