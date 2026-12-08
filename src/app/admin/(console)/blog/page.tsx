import Link from "next/link";
import { Plus } from "@phosphor-icons/react/dist/ssr";
import { requireRole } from "@/lib/auth/session";
import { prisma } from "@/lib/server/prisma";
import { isPublished, readFaqs, seoChecks, seoScore } from "@/lib/domain/blog";
import { AdminHeader } from "../_components/bits";
import { BlogList, type BlogRow } from "./blog-list";

export const dynamic = "force-dynamic";

export const metadata = { title: "Blog & SEO" };

/** Every post, newest first, with its live state and SEO score. */
export default async function AdminBlogPage() {
  await requireRole("ADMIN", "/admin/blog");
  const posts = await prisma.blogPost.findMany({ orderBy: [{ updatedAt: "desc" }], take: 500 });
  const now = new Date();

  const rows: BlogRow[] = posts.map((post) => {
    const checks = seoChecks({ ...post, faqs: readFaqs(post.faqs) });
    return {
      id: post.id,
      slug: post.slug,
      title: post.title,
      category: post.category,
      focusKeyword: post.focusKeyword,
      state: isPublished(post, now) ? "LIVE" : post.status === "PUBLISHED" ? "SCHEDULED" : "DRAFT",
      publishedAt: post.publishedAt?.toISOString() ?? null,
      updatedAt: post.updatedAt.toISOString(),
      score: seoScore(checks),
      noindex: post.noindex,
    };
  });

  return (
    <div>
      <AdminHeader
        title="Blog & SEO"
        lede="Write, edit and schedule guides. Each post is scored against an on-page SEO and AI-answer checklist as you write, and published posts go straight into the sitemap, RSS feed and llms.txt."
        action={
          <Link
            href="/admin/blog/new"
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-metal px-5 text-sm font-bold text-metal-ink shadow-card"
          >
            <Plus size={16} weight="bold" aria-hidden /> New post
          </Link>
        }
      />
      <BlogList posts={rows} />
    </div>
  );
}
