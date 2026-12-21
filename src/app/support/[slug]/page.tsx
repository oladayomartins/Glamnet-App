import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { HELP_ARTICLES, HELP_TOPICS, articleBySlug, helpArticleText } from "@/lib/domain/help-articles";
import { ContactCta } from "../contact-cta";
import { JsonLd, absoluteUrl, breadcrumbLd, organizationId } from "@/components/json-ld";

export function generateStaticParams() {
  return HELP_ARTICLES.map((article) => ({ slug: article.slug }));
}

export async function generateMetadata({ params }: PageProps<"/support/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const article = articleBySlug(slug);
  if (!article) return {};
  return {
    title: `${article.title} — Help`,
    description: article.summary,
    alternates: { canonical: `/support/${article.slug}` },
  };
}

/** One help article, with the rest of its topic beside it. */
export default async function HelpArticlePage({ params }: PageProps<"/support/[slug]">) {
  const { slug } = await params;
  const article = articleBySlug(slug);
  if (!article) notFound();

  const topic = HELP_TOPICS.find((entry) => entry.key === article.topic);
  const related = HELP_ARTICLES.filter((entry) => entry.topic === article.topic && entry.slug !== article.slug);

  return (
    <div data-page-width="wide" className="space-y-10 pb-12">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "Article",
          "@id": `${absoluteUrl(`/support/${article.slug}`)}#article`,
          headline: article.title,
          description: article.summary,
          articleBody: helpArticleText(article),
          url: absoluteUrl(`/support/${article.slug}`),
          inLanguage: "en-GB",
          articleSection: topic?.title,
          keywords: article.keywords?.join(", "),
          author: { "@id": organizationId() },
          publisher: { "@id": organizationId() },
        }}
      />
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Help centre", path: "/support" },
          { name: article.title, path: `/support/${article.slug}` },
        ])}
      />
      <Link href="/support" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft size={14} aria-hidden /> Help centre
      </Link>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <article className="max-w-2xl">
          {topic ? (
            <Link
              href={`/support#${topic.key}`}
              className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-muted hover:text-ink hover:underline"
            >
              {topic.title}
            </Link>
          ) : null}
          <h1 className="mt-3 font-display text-[2.25rem] font-extrabold leading-[1] tracking-[-0.04em] text-ink sm:text-[3rem]">{article.title}</h1>
          <p className="mt-4 text-[17px] text-ink-muted">{article.summary}</p>

          <div className="mt-6 space-y-4 text-[15px] leading-relaxed text-ink">
            {article.body.map((block, index) =>
              block.kind === "p" ? (
                <p key={index}>{block.text}</p>
              ) : block.kind === "list" ? (
                <ul key={index} className="list-disc space-y-1.5 pl-5 marker:text-ink-muted">
                  {block.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p key={index}>
                  <Link href={block.href} className="inline-flex items-center gap-1 font-semibold text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
                    {block.label} <ArrowRight size={13} weight="bold" aria-hidden />
                  </Link>
                </p>
              ),
            )}
          </div>
        </article>

        {related.length > 0 ? (
          <aside aria-label="Related articles" className="lg:pt-10">
            <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-muted">More in {topic?.title}</h2>
            <ul className="mt-3 divide-y divide-line overflow-hidden rounded-glam-lg bg-sunken">
              {related.map((entry) => (
                <li key={entry.slug}>
                  <Link href={`/support/${entry.slug}`} className="block px-4 py-3.5 text-sm font-medium text-ink hover:bg-line">
                    {entry.title}
                  </Link>
                </li>
              ))}
            </ul>
          </aside>
        ) : null}
      </div>

      <ContactCta />
    </div>
  );
}
