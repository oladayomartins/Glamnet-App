import { z } from "zod";
import { Prisma } from "@prisma/client";
import { patchSchema } from "@/lib/api/patch-schema";
import { isTrustedImageUrl } from "@/lib/imagekit";
import { BLOG_CATEGORIES, BLOG_STATUSES, DEFAULT_BLOG_AUTHOR, isBundledCover } from "@/lib/domain/blog";
import { slugify } from "@/lib/domain/markdown";
import { prisma } from "../prisma";
import { deleteImageKitFiles } from "../imagekit-admin";
import { AdminError, audit, safeLink } from "./core";

/**
 * Creating, editing and deleting blog posts from the admin console.
 *
 * Every change is audited. Publishing stamps publishedAt the first time, and
 * a future publishedAt schedules the post: the public pages only show posts
 * whose date has passed.
 */

const dateField = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value, ctx) => {
    if (value === undefined) return undefined;
    if (value === null || value === "") return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: "custom", message: "Not a valid date." });
      return z.NEVER;
    }
    return date;
  });

const faqInput = z.object({
  question: z.string().trim().min(3).max(300),
  answer: z.string().trim().min(3).max(2000),
});

export const blogInput = z.object({
  title: z.string().trim().min(5).max(160),
  slug: z.string().trim().max(90).default(""),
  metaTitle: z.string().trim().max(90).default(""),
  metaDescription: z.string().trim().max(200).default(""),
  excerpt: z.string().trim().max(400).default(""),
  summary: z.string().trim().max(2000).default(""),
  body: z.string().max(100_000).default(""),
  faqs: z.array(faqInput).max(20).default([]),
  category: z.enum(BLOG_CATEGORIES).default("Booking advice"),
  tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  focusKeyword: z.string().trim().max(80).default(""),
  coverImageUrl: z.string().trim().max(500).default(""),
  coverImageFileId: z.string().trim().max(200).default(""),
  coverImageAlt: z.string().trim().max(200).default(""),
  authorName: z.string().trim().max(80).default(DEFAULT_BLOG_AUTHOR),
  ctaLabel: z.string().trim().max(40).default(""),
  ctaUrl: z.string().trim().max(500).default(""),
  status: z.enum(BLOG_STATUSES).default("DRAFT"),
  publishedAt: dateField,
  noindex: z.boolean().default(false),
});

function checkImage(url: string | undefined) {
  // Our own media library only: the cover is rendered for every visitor.
  if (url && !isTrustedImageUrl(url) && !isBundledCover(url)) {
    throw new AdminError("Upload the cover image here rather than pasting a link.", 422);
  }
}

function cleanSlug(raw: string, title: string): string {
  const slug = slugify(raw || title);
  if (slug.length < 3) throw new AdminError("The URL slug needs at least three letters or numbers.", 422);
  return slug;
}

async function assertSlugFree(slug: string, exceptId?: string) {
  const clash = await prisma.blogPost.findUnique({ where: { slug }, select: { id: true } });
  if (clash && clash.id !== exceptId) {
    throw new AdminError(`Another post already uses /blog/${slug}. Choose a different URL.`, 409, "SLUG_TAKEN");
  }
}

const uniqueTags = (tags: string[]) => [...new Map(tags.map((tag) => [tag.toLowerCase(), tag])).values()];

export async function createBlogPost(actorEmail: string, raw: unknown) {
  const input = blogInput.parse(raw);
  checkImage(input.coverImageUrl);
  const slug = cleanSlug(input.slug, input.title);
  await assertSlugFree(slug);

  const publishedAt = input.publishedAt ?? (input.status === "PUBLISHED" ? new Date() : null);
  const post = await prisma.blogPost.create({
    data: {
      ...input,
      slug,
      tags: uniqueTags(input.tags),
      ctaUrl: safeLink(input.ctaUrl),
      faqs: input.faqs as Prisma.InputJsonValue,
      publishedAt,
      authorName: input.authorName || DEFAULT_BLOG_AUTHOR,
      createdBy: actorEmail,
    },
  });
  await audit(actorEmail, post.status === "PUBLISHED" ? "blog.publish" : "blog.create", { type: "BlogPost", id: post.id }, post.title);
  return post;
}

export async function updateBlogPost(actorEmail: string, id: string, raw: unknown) {
  const input = patchSchema(blogInput).parse(raw);
  checkImage(input.coverImageUrl);
  const current = await prisma.blogPost.findUnique({ where: { id } });
  if (!current) throw new AdminError("That post no longer exists.", 404, "NOT_FOUND");

  let slug: string | undefined;
  if (input.slug !== undefined && input.slug !== current.slug) {
    slug = cleanSlug(input.slug, input.title ?? current.title);
    if (slug !== current.slug) await assertSlugFree(slug, id);
  }

  // First publish stamps the date; after that the date is whatever the editor
  // set, so an update does not bump a post to the top of the list.
  const status = input.status ?? current.status;
  let publishedAt = input.publishedAt === undefined ? current.publishedAt : input.publishedAt;
  if (status === "PUBLISHED" && !publishedAt) publishedAt = new Date();

  const post = await prisma.blogPost.update({
    where: { id },
    data: {
      ...input,
      ...(slug ? { slug } : { slug: undefined }),
      ...(input.tags ? { tags: uniqueTags(input.tags) } : {}),
      ...(input.ctaUrl !== undefined ? { ctaUrl: safeLink(input.ctaUrl) } : {}),
      ...(input.faqs ? { faqs: input.faqs as Prisma.InputJsonValue } : {}),
      ...(input.authorName !== undefined ? { authorName: input.authorName || DEFAULT_BLOG_AUTHOR } : {}),
      publishedAt,
    },
  });

  if (input.coverImageFileId !== undefined && current.coverImageFileId && current.coverImageFileId !== input.coverImageFileId) {
    await deleteImageKitFiles([current.coverImageFileId]);
  }

  const action =
    status === "PUBLISHED" && current.status !== "PUBLISHED"
      ? "blog.publish"
      : status === "DRAFT" && current.status === "PUBLISHED"
        ? "blog.unpublish"
        : "blog.update";
  await audit(actorEmail, action, { type: "BlogPost", id }, post.title);
  return post;
}

export async function deleteBlogPost(actorEmail: string, id: string) {
  const current = await prisma.blogPost.findUnique({ where: { id } });
  if (!current) throw new AdminError("That post no longer exists.", 404, "NOT_FOUND");
  await prisma.blogPost.delete({ where: { id } });
  if (current.coverImageFileId) await deleteImageKitFiles([current.coverImageFileId]);
  await audit(actorEmail, "blog.delete", { type: "BlogPost", id }, current.title);
}
