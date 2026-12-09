import {
  blocksText,
  collectLinks,
  parseMarkdown,
  readingMinutes,
  wordCount,
  type Block,
} from "./markdown";

/**
 * Blog posts: the rules every post is held to, shared by the public pages,
 * the admin editor and the API, so the score an editor sees is the score the
 * page is built to.
 */

export const BLOG_CATEGORIES = [
  "Prices & costs",
  "Hair guides",
  "Bridal & events",
  "Nails & beauty",
  "Booking advice",
  "For vendors",
] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];

export const BLOG_STATUSES = ["DRAFT", "PUBLISHED"] as const;
export type BlogStatus = (typeof BLOG_STATUSES)[number];

export interface BlogFaq {
  question: string;
  answer: string;
}

export const DEFAULT_BLOG_AUTHOR = "GLAMNET Editorial Team";

/** Length windows search engines show without cutting off. */
export const META_TITLE_RANGE = { min: 30, max: 60 } as const;
export const META_DESCRIPTION_RANGE = { min: 110, max: 160 } as const;
export const TARGET_WORDS = 800;

/** Whether a post is visible to the public at `now`: published and due. */
export function isPublished(
  post: { status: string; publishedAt: Date | string | null },
  now = new Date(),
): boolean {
  if (post.status !== "PUBLISHED" || !post.publishedAt) return false;
  return new Date(post.publishedAt).getTime() <= now.getTime();
}

/** The FAQ JSON column, read defensively: anything malformed is dropped. */
export function readFaqs(value: unknown): BlogFaq[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is { question: unknown; answer: unknown } => typeof entry === "object" && entry !== null)
    .map((entry) => ({
      question: typeof entry.question === "string" ? entry.question.trim() : "",
      answer: typeof entry.answer === "string" ? entry.answer.trim() : "",
    }))
    .filter((entry) => entry.question && entry.answer);
}

/** Key takeaways are stored one per line. */
export function takeawayLines(summary: string): string[] {
  return summary
    .split("\n")
    .map((line) => line.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean);
}

export interface BlogAnalysis {
  blocks: Block[];
  words: number;
  minutes: number;
  headings: { id: string; text: string; level: 2 | 3 | 4 }[];
}

export function analyseBody(body: string): BlogAnalysis {
  const blocks = parseMarkdown(body);
  const words = wordCount(blocksText(blocks));
  return {
    blocks,
    words,
    minutes: readingMinutes(words),
    headings: blocks.flatMap((block) =>
      block.kind === "heading" ? [{ id: block.id, text: block.text, level: block.level }] : [],
    ),
  };
}

export interface SeoCheck {
  key: string;
  label: string;
  ok: boolean;
  /** What to change, shown when the check fails. */
  hint: string;
  /** Advisory checks lower the score less than essentials. */
  weight: 1 | 2;
}

export interface SeoInput {
  title: string;
  metaTitle: string;
  metaDescription: string;
  slug: string;
  focusKeyword: string;
  excerpt: string;
  summary: string;
  body: string;
  coverImageUrl: string;
  coverImageAlt: string;
  faqs: BlogFaq[];
}

const contains = (haystack: string, needle: string) =>
  needle.trim().length > 0 && haystack.toLowerCase().includes(needle.trim().toLowerCase());

const STOP_WORDS = new Set(["a", "an", "and", "the", "of", "in", "for", "to", "on", "vs", "or", "near", "me", "my"]);

/**
 * A close variation: every meaningful word of the keyword appears as a word,
 * in any order — "knotless braids price in the UK" matches
 * "knotless braids price uk". Headings read naturally this way.
 */
export function mentionsKeyword(haystack: string, keyword: string): boolean {
  const words = new Set(haystack.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const wanted = (keyword.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !STOP_WORDS.has(word));
  return wanted.length > 0 && wanted.every((word) => words.has(word));
}

/**
 * The on-page checklist: classic search signals plus what answer engines
 * quote from — a direct summary, question-led headings and an FAQ.
 */
export function seoChecks(input: SeoInput): SeoCheck[] {
  const { blocks, words, headings } = analyseBody(input.body);
  const metaTitle = (input.metaTitle || input.title).trim();
  const description = (input.metaDescription || input.excerpt).trim();
  const keyword = input.focusKeyword.trim();
  const firstParagraph = blocks.find((block) => block.kind === "paragraph");
  const opening = firstParagraph ? blocksText([firstParagraph]) : "";
  const h2s = headings.filter((heading) => heading.level === 2);
  const links = collectLinks(blocks);
  const internal = links.filter((link) => !link.external).length;
  const questionHeadings = headings.filter((heading) => heading.text.trim().endsWith("?")).length;
  const keywordSlug = keyword
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 2)
    .every((word) => input.slug.includes(word.replace(/[^a-z0-9]/g, "")));

  return [
    {
      key: "keyword",
      label: "Focus keyword set",
      ok: keyword.length >= 3,
      hint: "Choose the one search phrase this post should rank for, e.g. “knotless braids price uk”.",
      weight: 2,
    },
    {
      key: "title-length",
      label: `SEO title is ${META_TITLE_RANGE.min}–${META_TITLE_RANGE.max} characters (${metaTitle.length})`,
      ok: metaTitle.length >= META_TITLE_RANGE.min && metaTitle.length <= META_TITLE_RANGE.max,
      hint: "Longer titles are cut off in results; very short ones waste the space.",
      weight: 2,
    },
    {
      key: "title-keyword",
      label: "Keyword in the SEO title",
      ok: contains(metaTitle, keyword),
      hint: "Put the focus keyword near the start of the title.",
      weight: 2,
    },
    {
      key: "description-length",
      label: `Meta description is ${META_DESCRIPTION_RANGE.min}–${META_DESCRIPTION_RANGE.max} characters (${description.length})`,
      ok: description.length >= META_DESCRIPTION_RANGE.min && description.length <= META_DESCRIPTION_RANGE.max,
      hint: "Write one or two sentences that answer the search and invite the click.",
      weight: 2,
    },
    {
      key: "description-keyword",
      label: "Keyword in the meta description",
      ok: contains(description, keyword) || mentionsKeyword(description, keyword),
      hint: "Search engines bold matching words in the snippet.",
      weight: 1,
    },
    {
      key: "slug",
      label: "Short URL containing the keyword",
      ok: input.slug.length > 0 && input.slug.length <= 70 && (keyword ? keywordSlug : true),
      hint: "Keep the URL short and use the keyword's main words.",
      weight: 1,
    },
    {
      key: "intro-keyword",
      label: "Keyword in the opening paragraph",
      ok: contains(opening, keyword),
      hint: "Answer the search in the first paragraph, using the keyword.",
      weight: 2,
    },
    {
      key: "length",
      label: `At least ${TARGET_WORDS} words (${words})`,
      ok: words >= TARGET_WORDS,
      hint: "Thorough guides out-rank thin ones. Cover prices, timings, what to ask and FAQs.",
      weight: 1,
    },
    {
      key: "headings",
      label: `At least 3 H2 sections (${h2s.length})`,
      ok: h2s.length >= 3,
      hint: "Break the post up with ## headings; they become the table of contents.",
      weight: 2,
    },
    {
      key: "heading-keyword",
      label: "Keyword in at least one H2",
      ok: h2s.some((heading) => mentionsKeyword(heading.text, keyword)),
      hint: "Use the keyword, or a close variation, in a section heading.",
      weight: 1,
    },
    {
      key: "questions",
      label: "Question-led headings for answer engines",
      ok: questionHeadings >= 2,
      hint: "Phrase two or more headings as the questions people ask (“How long do … last?”).",
      weight: 1,
    },
    {
      key: "internal-links",
      label: `At least 2 links to GLAMNET pages (${internal})`,
      ok: internal >= 2,
      hint: "Link to /search, /salons, a city page or another guide.",
      weight: 2,
    },
    {
      key: "summary",
      label: "Key takeaways written",
      ok: takeawayLines(input.summary).length >= 3,
      hint: "Three to five one-line takeaways. AI assistants and featured snippets quote these.",
      weight: 1,
    },
    {
      key: "faqs",
      label: `At least 3 FAQs (${input.faqs.length})`,
      ok: input.faqs.length >= 3,
      hint: "FAQs are marked up for search and are what assistants answer from.",
      weight: 2,
    },
    {
      key: "image",
      label: "Cover image with alt text",
      ok: input.coverImageUrl.trim().length > 0 && input.coverImageAlt.trim().length >= 5,
      hint: "Add a cover photo and describe it in the alt text.",
      weight: 1,
    },
  ];
}

/** 0–100, weighting the essentials double. */
export function seoScore(checks: SeoCheck[]): number {
  const total = checks.reduce((sum, check) => sum + check.weight, 0);
  const passed = checks.reduce((sum, check) => sum + (check.ok ? check.weight : 0), 0);
  return total === 0 ? 0 : Math.round((passed / total) * 100);
}

/**
 * Covers shipped with the app, under public/images/blog. They are ours, like
 * the media library, so they may be rendered and stored as a post's cover.
 */
const BUNDLED_COVER = /^\/images\/blog\/[a-z0-9-]+\.(?:jpg|webp|png)$/;

export function isBundledCover(url: string): boolean {
  return BUNDLED_COVER.test(url);
}
