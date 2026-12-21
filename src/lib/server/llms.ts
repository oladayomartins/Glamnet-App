import { HELP_ARTICLES, HELP_TOPICS, type HelpArticle } from "@/lib/domain/help-articles";
import { citySlug } from "@/lib/domain/postcode";
import { specialismsLine } from "@/lib/domain/specialisms";
import { LISTED_VENDOR } from "@/lib/domain/vendor-setup";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE, siteUrl } from "@/lib/site";
import { allPublishedPosts, type PublicPost } from "./blog";
import { listCategories } from "./categories";
import { listCities } from "./cities";
import { prisma } from "./prisma";

/**
 * /llms.txt and /llms-full.txt (llmstxt.org): a plain Markdown map of the
 * site for AI assistants and answer engines, which read text far more
 * reliably than they read app pages. The index links out; the full file
 * carries the guides and help articles themselves.
 */

/**
 * The opening paragraphs, with the specialisms read from the live categories
 * rather than written out here. A hard-coded list went stale as soon as an
 * admin added a category, and these files are what answer engines read.
 */
function about(specialisms: string | null): string[] {
  return [
    `${SITE_NAME} is ${SITE_TAGLINE.charAt(0).toLowerCase()}${SITE_TAGLINE.slice(1)}.`,
    "Customers search by service and postcode and book independent, specialist vendors — home salons, private rooms, rented chairs and mobile vendors who travel to the client.",
    ...(specialisms ? [specialisms] : []),
    "How payment works: the full price is shown before booking and the customer's card is only held (authorised), not charged. When the appointment is finished the customer gives the vendor a 4-digit PIN, which releases the payment. If something is wrong they keep the PIN and raise it with GLAMNET while the money stays on hold.",
    "Short-notice (emergency) bookings: an appointment requested shortly before its start time is flagged as an emergency booking, carries a surcharge shown upfront, and is booked directly with a vendor the customer chooses who is genuinely free at that time.",
    "Vendors list for free with a storefront at /pro/{handle}, a calendar that cannot double-book, and payouts released by the client's PIN.",
  ];
}

/** The specialisms clause, or null if the categories cannot be read. */
async function specialisms(): Promise<string | null> {
  try {
    return specialismsLine(await listCategories());
  } catch {
    return null;
  }
}

const KEY_PAGES: [string, string, string][] = [
  ["Find a vendor near you", "/salons", "UK-wide directory of verified vendors, sorted by distance from a postcode."],
  ["Search services", "/search", "Search a service (e.g. knotless braids) and see real start times and prices."],
  ["How it works", "/how-it-works", "The booking, payment-hold and PIN-release process step by step."],
  ["Become a vendor", "/become-a-vendor", "How beauty professionals list their business on GLAMNET."],
  ["Gift vouchers", "/gift-vouchers", "Buy a gift voucher to spend with any vendor on GLAMNET."],
  ["Beauty guides", "/blog", "Price guides, how-tos and booking advice."],
  ["Help centre", "/support", "Answers about booking, payments, refunds and accounts."],
  ["Cancellation policy", "/cancellations", "Cancellation and refund rules."],
  ["Terms", "/terms", "Terms of service."],
  ["Privacy", "/privacy", "Privacy policy."],
];

async function liveCities(): Promise<string[]> {
  try {
    const [listed, hubs] = await Promise.all([
      listCities(),
      prisma.hub.findMany({ where: { providers: { some: { ...LISTED_VENDOR } } }, select: { city: true }, distinct: ["city"] }),
    ]);
    return [...new Set([...listed.map((city) => city.name), ...hubs.map((hub) => hub.city)])].sort();
  } catch {
    return [];
  }
}

async function posts(): Promise<PublicPost[]> {
  return (await allPublishedPosts().catch(() => [])).filter((post) => !post.noindex);
}

export async function llmsIndex(): Promise<string> {
  const base = siteUrl();
  const [guides, cities, specialismsClause] = await Promise.all([posts(), liveCities(), specialisms()]);
  const lines: string[] = [`# ${SITE_NAME}`, "", `> ${SITE_DESCRIPTION}`, "", ...about(specialismsClause), ""];

  lines.push("## Key pages", "");
  for (const [title, path, note] of KEY_PAGES) lines.push(`- [${title}](${base}${path}): ${note}`);
  lines.push("");

  if (guides.length > 0) {
    lines.push("## Guides", "");
    for (const post of guides) {
      lines.push(`- [${post.title}](${base}/blog/${post.slug}): ${post.metaDescription || post.excerpt}`);
    }
    lines.push("");
  }

  if (cities.length > 0) {
    lines.push("## Cities", "");
    for (const city of cities) lines.push(`- [Beauty vendors in ${city}](${base}/${citySlug(city)}/salons)`);
    lines.push("");
  }

  lines.push("## Help", "");
  for (const topic of HELP_TOPICS) {
    for (const article of HELP_ARTICLES.filter((entry) => entry.topic === topic.key)) {
      lines.push(`- [${article.title}](${base}/support/${article.slug}): ${article.summary}`);
    }
  }
  lines.push("", "## Optional", "", `- [Full text of guides and help articles](${base}/llms-full.txt)`, `- [RSS feed of guides](${base}/blog/feed.xml)`, "");
  return lines.join("\n");
}

function helpMarkdown(article: HelpArticle, base: string): string {
  const body = article.body
    .map((block) =>
      block.kind === "p"
        ? block.text
        : block.kind === "list"
          ? block.items.map((item) => `- ${item}`).join("\n")
          : `[${block.label}](${block.href.startsWith("/") ? base + block.href : block.href})`,
    )
    .join("\n\n");
  return `### ${article.title}\n\nSource: ${base}/support/${article.slug}\n\n${article.summary}\n\n${body}`;
}

/** Site-relative links in a post's Markdown, made absolute for off-site readers. */
function absoluteLinks(markdown: string, base: string): string {
  return markdown.replace(/\]\((\/[^)\s]*)\)/g, (_, path: string) => `](${base}${path})`);
}

export async function llmsFull(): Promise<string> {
  const base = siteUrl();
  const [guides, specialismsClause] = await Promise.all([posts(), specialisms()]);
  const parts: string[] = [`# ${SITE_NAME} — full text`, "", `> ${SITE_DESCRIPTION}`, "", ...about(specialismsClause), ""];

  if (guides.length > 0) {
    parts.push("## Guides", "");
    for (const post of guides) {
      const takeaways = post.summary
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => `- ${line.replace(/^[-*•]\s*/, "")}`);
      parts.push(
        `### ${post.title}`,
        "",
        `Source: ${base}/blog/${post.slug}`,
        `Published: ${post.publishedAt.toISOString().slice(0, 10)} · Updated: ${post.updatedAt.toISOString().slice(0, 10)}`,
        "",
        post.excerpt,
        "",
        ...(takeaways.length > 0 ? ["Key takeaways:", ...takeaways, ""] : []),
        absoluteLinks(post.body, base).replace(/^(#{2,3}) /gm, "#$1 "),
        "",
        ...(post.faqs.length > 0 ? ["#### FAQs", "", ...post.faqs.flatMap((faq) => [`**${faq.question}**`, faq.answer, ""])] : []),
        "---",
        "",
      );
    }
  }

  parts.push("## Help centre", "");
  for (const article of HELP_ARTICLES) parts.push(helpMarkdown(article, base), "");
  return parts.join("\n");
}
