import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth/session";
import { prisma } from "@/lib/server/prisma";
import { readFaqs } from "@/lib/domain/blog";
import { siteUrl } from "@/lib/site";
import { BlogEditor } from "../blog-editor";

export const dynamic = "force-dynamic";

export const metadata = { title: "Edit post" };

export default async function EditBlogPostPage({ params }: PageProps<"/admin/blog/[id]">) {
  const { id } = await params;
  await requireRole("ADMIN", `/admin/blog/${id}`);
  const post = await prisma.blogPost.findUnique({ where: { id } });
  if (!post) notFound();

  return (
    <BlogEditor
      siteOrigin={siteUrl()}
      initial={{
        id: post.id,
        title: post.title,
        slug: post.slug,
        metaTitle: post.metaTitle,
        metaDescription: post.metaDescription,
        excerpt: post.excerpt,
        summary: post.summary,
        body: post.body,
        faqs: readFaqs(post.faqs),
        category: post.category,
        tags: post.tags,
        focusKeyword: post.focusKeyword,
        coverImageUrl: post.coverImageUrl,
        coverImageFileId: post.coverImageFileId,
        coverImageAlt: post.coverImageAlt,
        authorName: post.authorName,
        ctaLabel: post.ctaLabel,
        ctaUrl: post.ctaUrl,
        status: post.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT",
        publishedAt: post.publishedAt?.toISOString() ?? null,
        noindex: post.noindex,
      }}
    />
  );
}
