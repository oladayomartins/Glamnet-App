"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowSquareOut, CheckCircle, Plus, Trash, WarningCircle } from "@phosphor-icons/react";
import { Button } from "@/components/ui";
import { ImageUpload, type UploadedImage } from "@/components/image-upload";
import { Markdown } from "@/components/markdown";
import {
  BLOG_CATEGORIES,
  META_DESCRIPTION_RANGE,
  META_TITLE_RANGE,
  analyseBody,
  seoChecks,
  seoScore,
  takeawayLines,
  type BlogFaq,
} from "@/lib/domain/blog";
import { slugify } from "@/lib/domain/markdown";
import { ErrorNote, fieldClass, Panel } from "../_components/bits";
import { fromLocalInput, toLocalInput } from "../_components/date-input";
import { scoreTone } from "./blog-list";

export interface EditablePost {
  id: string;
  title: string;
  slug: string;
  metaTitle: string;
  metaDescription: string;
  excerpt: string;
  summary: string;
  body: string;
  faqs: BlogFaq[];
  category: string;
  tags: string[];
  focusKeyword: string;
  coverImageUrl: string;
  coverImageFileId: string;
  coverImageAlt: string;
  authorName: string;
  ctaLabel: string;
  ctaUrl: string;
  status: "DRAFT" | "PUBLISHED";
  publishedAt: string | null;
  noindex: boolean;
}

const MARKDOWN_HELP =
  "## Heading · ### Subheading · **bold** · *italic* · [link text](/search?q=braids) · - bullet · 1. numbered · > tip · | table | rows |";

export function BlogEditor({ initial, siteOrigin }: { initial: EditablePost | null; siteOrigin: string }) {
  const router = useRouter();
  const [post, setPost] = useState<Omit<EditablePost, "id">>(
    initial ?? {
      title: "",
      slug: "",
      metaTitle: "",
      metaDescription: "",
      excerpt: "",
      summary: "",
      body: "",
      faqs: [],
      category: "Booking advice",
      tags: [],
      focusKeyword: "",
      coverImageUrl: "",
      coverImageFileId: "",
      coverImageAlt: "",
      authorName: "GLAMNET Editorial Team",
      ctaLabel: "",
      ctaUrl: "",
      status: "DRAFT",
      publishedAt: null,
      noindex: false,
    },
  );
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const set = <K extends keyof typeof post>(key: K, value: (typeof post)[K]) => {
    setPost((current) => ({ ...current, [key]: value }));
    setSaved(null);
  };

  const analysis = useMemo(() => analyseBody(post.body), [post.body]);
  const faqs = useMemo(() => post.faqs.filter((faq) => faq.question.trim() && faq.answer.trim()), [post.faqs]);
  const checks = useMemo(() => seoChecks({ ...post, faqs }), [post, faqs]);
  const score = seoScore(checks);
  const metaTitle = post.metaTitle || post.title;
  const metaDescription = post.metaDescription || post.excerpt;

  const save = async (status?: "DRAFT" | "PUBLISHED") => {
    setSaving(true);
    setError(null);
    const payload = {
      ...post,
      status: status ?? post.status,
      faqs,
      publishedAt: post.publishedAt,
    };
    try {
      const response = await fetch(initial ? `/api/admin/blog/${initial.id}` : "/api/admin/blog", {
        method: initial ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        const issue = result.error?.issues?.[0];
        const field = Array.isArray(issue?.path) ? issue.path.join(".") : issue?.path;
        throw new Error(issue ? `${field || "Field"}: ${issue.message}` : (result.error?.message ?? "That did not save."));
      }
      const savedPost = result.post as { id: string; slug: string; status: "DRAFT" | "PUBLISHED"; publishedAt: string | null };
      setPost((current) => ({ ...current, slug: savedPost.slug, status: savedPost.status, publishedAt: savedPost.publishedAt }));
      setSaved(savedPost.status === "PUBLISHED" ? "Saved and published." : "Draft saved.");
      if (!initial) router.replace(`/admin/blog/${savedPost.id}`);
      else router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That did not save.");
    } finally {
      setSaving(false);
    }
  };

  const image: UploadedImage | null = post.coverImageUrl ? { url: post.coverImageUrl, fileId: post.coverImageFileId } : null;
  const scheduled = post.status === "PUBLISHED" && post.publishedAt && new Date(post.publishedAt) > new Date();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/admin/blog" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
          <ArrowLeft size={14} aria-hidden /> All posts
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {initial && post.status === "PUBLISHED" && !scheduled ? (
            <a
              href={`/blog/${post.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-ink bg-sunken hover:bg-line [.bg-sunken_&]:bg-surface"
            >
              View live <ArrowSquareOut size={14} aria-hidden />
            </a>
          ) : null}
          <Button variant="secondary" disabled={saving || post.title.trim().length < 5} onClick={() => save()}>
            {saving ? "Saving…" : post.status === "PUBLISHED" ? "Save changes" : "Save draft"}
          </Button>
          {post.status === "PUBLISHED" ? (
            <Button variant="ghost" disabled={saving} onClick={() => save("DRAFT")}>
              Unpublish
            </Button>
          ) : (
            <Button disabled={saving || post.title.trim().length < 5} onClick={() => save("PUBLISHED")}>
              {post.publishedAt && new Date(post.publishedAt) > new Date() ? "Schedule" : "Publish"}
            </Button>
          )}
        </div>
      </div>

      <ErrorNote>{error}</ErrorNote>
      {saved ? <p className="rise-in rounded-glam border-l-4 border-normal bg-sunken [.bg-sunken_&]:bg-surface p-3 text-sm text-ink">{saved}</p> : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5">
          {/* --- The article --------------------------------------------- */}
          <Panel className="space-y-4 p-4 sm:p-5">
            <label className="block">
              <span className="text-xs text-ink-muted">Title (the page’s H1)</span>
              <input
                value={post.title}
                onChange={(event) => {
                  set("title", event.target.value);
                  if (!slugTouched) set("slug", slugify(event.target.value));
                }}
                className={`${fieldClass} text-lg font-semibold`}
                maxLength={160}
                placeholder="How Much Do Knotless Braids Cost in the UK?"
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs text-ink-muted">Focus keyword</span>
                <input
                  value={post.focusKeyword}
                  onChange={(event) => set("focusKeyword", event.target.value)}
                  className={fieldClass}
                  maxLength={80}
                  placeholder="knotless braids price uk"
                />
              </label>
              <label className="block">
                <span className="text-xs text-ink-muted">URL</span>
                <div className="mt-1 flex items-center rounded-glam-sm border border-line bg-surface pl-3 text-sm text-ink-muted focus-within:border-ink">
                  /blog/
                  <input
                    value={post.slug}
                    onChange={(event) => {
                      setSlugTouched(true);
                      set("slug", event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"));
                    }}
                    className="w-full bg-transparent px-1 py-2 text-ink outline-none"
                    maxLength={90}
                  />
                </div>
              </label>
            </div>
            <label className="block">
              <span className="text-xs text-ink-muted">Excerpt / standfirst (shown under the title and on cards)</span>
              <textarea value={post.excerpt} onChange={(event) => set("excerpt", event.target.value)} rows={2} className={fieldClass} maxLength={400} />
            </label>
            <label className="block">
              <span className="text-xs text-ink-muted">
                Key takeaways, one per line — the direct answer at the top of the post ({takeawayLines(post.summary).length})
              </span>
              <textarea
                value={post.summary}
                onChange={(event) => set("summary", event.target.value)}
                rows={4}
                className={fieldClass}
                maxLength={2000}
                placeholder={"Knotless braids in the UK usually cost £120–£250.\nExpect 4–8 hours in the chair.\nThey last 6–8 weeks with care."}
              />
            </label>
          </Panel>

          <Panel className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="tablist" aria-label="Editor view" className="flex gap-1 rounded-full bg-sunken [.bg-sunken_&]:bg-surface p-1">
                {(["write", "preview"] as const).map((key) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => setTab(key)}
                    className={`min-h-9 rounded-full px-4 text-sm font-semibold capitalize ${tab === key ? "bg-surface text-ink shadow-card" : "text-ink-muted"}`}
                  >
                    {key}
                  </button>
                ))}
              </div>
              <p className="text-xs text-ink-muted" data-numeric>
                {analysis.words.toLocaleString("en-GB")} words · {analysis.minutes} min read · {analysis.headings.filter((h) => h.level === 2).length} sections
              </p>
            </div>
            {tab === "write" ? (
              <>
                <textarea
                  value={post.body}
                  onChange={(event) => set("body", event.target.value)}
                  rows={28}
                  className={`${fieldClass} font-mono text-[13px] leading-relaxed`}
                  placeholder="Open with a paragraph that answers the search directly, then break the guide into ## sections."
                />
                <p className="mt-2 text-xs text-ink-muted">{MARKDOWN_HELP}</p>
              </>
            ) : (
              <div className="mt-4 max-w-2xl">
                <h1 className="font-display text-[2rem] font-extrabold leading-[1.05] tracking-[-0.035em] text-ink sm:text-[2.25rem]">{post.title || "Untitled"}</h1>
                {post.excerpt ? <p className="mt-2 text-[17px] text-ink-muted">{post.excerpt}</p> : null}
                <div className="mt-6">
                  <Markdown blocks={analysis.blocks} />
                </div>
              </div>
            )}
          </Panel>

          {/* --- FAQs ---------------------------------------------------- */}
          <Panel className="space-y-3 p-4 sm:p-5">
            <div>
              <h2 className="font-semibold text-ink">FAQs</h2>
              <p className="text-xs text-ink-muted">
                Shown at the end of the post and marked up as an FAQ for search engines and AI assistants. Answer in two or three plain sentences.
              </p>
            </div>
            {post.faqs.map((faq, index) => (
              <div key={index} className="space-y-2 rounded-glam border border-line p-3">
                <div className="flex items-start gap-2">
                  <input
                    value={faq.question}
                    onChange={(event) => set("faqs", post.faqs.map((entry, i) => (i === index ? { ...entry, question: event.target.value } : entry)))}
                    className={`${fieldClass} mt-0 font-semibold`}
                    placeholder="Question"
                    maxLength={300}
                  />
                  <button
                    type="button"
                    aria-label="Remove this FAQ"
                    onClick={() => set("faqs", post.faqs.filter((_, i) => i !== index))}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-sunken [.bg-sunken_&]:hover:bg-line hover:text-ink"
                  >
                    <Trash size={16} aria-hidden />
                  </button>
                </div>
                <textarea
                  value={faq.answer}
                  onChange={(event) => set("faqs", post.faqs.map((entry, i) => (i === index ? { ...entry, answer: event.target.value } : entry)))}
                  rows={3}
                  className="min-h-11 w-full rounded-full border border-transparent bg-sunken px-4 text-sm text-ink outline-none transition ease-glam hover:border-line focus:border-ink focus:bg-surface"
                  placeholder="Answer"
                  maxLength={2000}
                />
              </div>
            ))}
            <Button variant="secondary" onClick={() => set("faqs", [...post.faqs, { question: "", answer: "" }])}>
              <Plus size={15} weight="bold" aria-hidden /> Add a question
            </Button>
          </Panel>

          {/* --- Search appearance -------------------------------------- */}
          <Panel className="space-y-3 p-4 sm:p-5">
            <h2 className="font-semibold text-ink">Search appearance</h2>
            <div className="rounded-glam-lg bg-sunken p-4 [.bg-sunken_&]:bg-surface">
              <p className="truncate text-xs text-ink-muted">
                {siteOrigin.replace(/^https?:\/\//, "")} › blog › {post.slug || "…"}
              </p>
              <p className="mt-1 line-clamp-1 text-lg text-[#1a0dab] dark:text-[#8ab4f8]">{metaTitle || "Your SEO title"}</p>
              <p className="mt-0.5 line-clamp-2 text-sm text-ink-muted">{metaDescription || "Your meta description shows here."}</p>
            </div>
            <label className="block">
              <span className="text-xs text-ink-muted">
                SEO title — {metaTitle.length}/{META_TITLE_RANGE.max} (leave blank to use the title)
              </span>
              <input value={post.metaTitle} onChange={(event) => set("metaTitle", event.target.value)} className={fieldClass} maxLength={90} />
            </label>
            <label className="block">
              <span className="text-xs text-ink-muted">
                Meta description — {metaDescription.length}/{META_DESCRIPTION_RANGE.max} (leave blank to use the excerpt)
              </span>
              <textarea value={post.metaDescription} onChange={(event) => set("metaDescription", event.target.value)} rows={2} className={fieldClass} maxLength={200} />
            </label>
            <label className="flex items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={post.noindex}
                onChange={(event) => set("noindex", event.target.checked)}
                className="h-4 w-4 accent-[var(--glam-ink)]"
              />
              Hide from search engines (noindex) — keeps the page live but out of Google and the sitemap
            </label>
          </Panel>
        </div>

        {/* --- Sidebar ------------------------------------------------------ */}
        <div className="space-y-5 xl:sticky xl:top-20 xl:self-start">
          <Panel className="p-4">
            <div className="flex items-end justify-between">
              <h2 className="font-semibold text-ink">SEO & AI readiness</h2>
              <p className={`font-display text-3xl font-bold tabular-nums ${scoreTone(score)}`} data-numeric>
                {score}
              </p>
            </div>
            <ul className="mt-3 space-y-2">
              {checks.map((check) => (
                <li key={check.key} className="flex gap-2 text-sm">
                  {check.ok ? (
                    <CheckCircle size={17} weight="fill" className="mt-0.5 shrink-0 text-normal" aria-label="Done" />
                  ) : (
                    <WarningCircle size={17} weight="fill" className="mt-0.5 shrink-0 text-warning" aria-label="To do" />
                  )}
                  <span>
                    <span className={check.ok ? "text-ink-muted" : "text-ink"}>{check.label}</span>
                    {check.ok ? null : <span className="block text-xs text-ink-muted">{check.hint}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel className="space-y-3 p-4">
            <h2 className="font-semibold text-ink">Publishing</h2>
            <p className="text-sm text-ink-muted">
              {post.status === "PUBLISHED" ? (scheduled ? "Scheduled — goes live on the date below." : "Live on the site.") : "Draft — only admins can see it."}
            </p>
            <label className="block">
              <span className="text-xs text-ink-muted">Publish date (a future date schedules it)</span>
              <input
                type="datetime-local"
                value={toLocalInput(post.publishedAt)}
                onChange={(event) => set("publishedAt", fromLocalInput(event.target.value))}
                className={fieldClass}
              />
            </label>
            <label className="block">
              <span className="text-xs text-ink-muted">Category</span>
              <select value={post.category} onChange={(event) => set("category", event.target.value)} className={fieldClass}>
                {BLOG_CATEGORIES.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-ink-muted">Tags, comma separated</span>
              <input
                value={post.tags.join(", ")}
                onChange={(event) =>
                  set(
                    "tags",
                    event.target.value.split(",").map((tag) => tag.trimStart()).filter((tag, i, all) => tag || i === all.length - 1),
                  )
                }
                onBlur={() => set("tags", post.tags.map((tag) => tag.trim()).filter(Boolean))}
                className={fieldClass}
              />
            </label>
            <label className="block">
              <span className="text-xs text-ink-muted">Author</span>
              <input value={post.authorName} onChange={(event) => set("authorName", event.target.value)} className={fieldClass} maxLength={80} />
            </label>
          </Panel>

          <Panel className="space-y-3 p-4">
            <h2 className="font-semibold text-ink">Cover image</h2>
            <ImageUpload
              folder="blog"
              value={image}
              onChange={(next) => {
                setPost((current) => ({ ...current, coverImageUrl: next?.url ?? "", coverImageFileId: next?.fileId ?? "" }));
                setSaved(null);
              }}
              label="Cover image"
              hint="Landscape, at least 1200 × 630. Also used as the link preview."
            />
            <label className="block">
              <span className="text-xs text-ink-muted">Alt text (describe the photo)</span>
              <input value={post.coverImageAlt} onChange={(event) => set("coverImageAlt", event.target.value)} className={fieldClass} maxLength={200} />
            </label>
          </Panel>

          <Panel className="space-y-3 p-4">
            <h2 className="font-semibold text-ink">Call to action</h2>
            <p className="text-xs text-ink-muted">The button at the end of the post. Leave blank for “Find a vendor near you”.</p>
            <label className="block">
              <span className="text-xs text-ink-muted">Button text</span>
              <input value={post.ctaLabel} onChange={(event) => set("ctaLabel", event.target.value)} className={fieldClass} maxLength={40} placeholder="Book knotless braids" />
            </label>
            <label className="block">
              <span className="text-xs text-ink-muted">Button link</span>
              <input value={post.ctaUrl} onChange={(event) => set("ctaUrl", event.target.value)} className={fieldClass} maxLength={500} placeholder="/search?q=knotless+braids" />
            </label>
          </Panel>
        </div>
      </div>
    </div>
  );
}
