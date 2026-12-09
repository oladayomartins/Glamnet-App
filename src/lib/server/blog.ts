import { cache } from "react";
import type { BlogPost } from "@prisma/client";
import { readFaqs, type BlogFaq } from "@/lib/domain/blog";
import { prisma } from "./prisma";

/**
 * Public reads for the blog. Only posts that are published and due are ever
 * returned: a draft or a scheduled post 404s until its date.
 */

export type PublicPost = Omit<BlogPost, "faqs"> & { faqs: BlogFaq[]; publishedAt: Date };

const publishedWhere = (now = new Date()) => ({
  status: "PUBLISHED",
  publishedAt: { not: null, lte: now },
});

function toPublic(post: BlogPost): PublicPost {
  return { ...post, faqs: readFaqs(post.faqs), publishedAt: post.publishedAt ?? post.createdAt };
}

/** Card fields only: the list pages never need the body. */
const CARD_SELECT = {
  id: true,
  slug: true,
  title: true,
  excerpt: true,
  category: true,
  coverImageUrl: true,
  coverImageAlt: true,
  publishedAt: true,
  updatedAt: true,
  body: true,
} as const;

export interface PostCard {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  coverImageUrl: string;
  coverImageAlt: string;
  publishedAt: Date;
  updatedAt: Date;
  minutes: number;
}

function toCard(post: {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  coverImageUrl: string;
  coverImageAlt: string;
  publishedAt: Date | null;
  updatedAt: Date;
  body: string;
}): PostCard {
  const words = post.body.split(/\s+/).filter(Boolean).length;
  return {
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    category: post.category,
    coverImageUrl: post.coverImageUrl,
    coverImageAlt: post.coverImageAlt,
    publishedAt: post.publishedAt ?? post.updatedAt,
    updatedAt: post.updatedAt,
    minutes: Math.max(1, Math.round(words / 220)),
  };
}

export async function listPostCards(options: { category?: string; take?: number } = {}): Promise<PostCard[]> {
  const posts = await prisma.blogPost.findMany({
    where: { ...publishedWhere(), ...(options.category ? { category: options.category } : {}) },
    orderBy: { publishedAt: "desc" },
    take: options.take ?? 100,
    select: CARD_SELECT,
  });
  return posts.map(toCard);
}

/** Categories that have at least one live post, for the filter chips. */
export async function liveCategories(): Promise<string[]> {
  const rows = await prisma.blogPost.groupBy({ by: ["category"], where: publishedWhere() });
  return rows.map((row) => row.category);
}

/** One live post, or null. Cached per request: metadata and page share it. */
export const getPublishedPost = cache(async (slug: string): Promise<PublicPost | null> => {
  const post = await prisma.blogPost.findFirst({ where: { slug, ...publishedWhere() } });
  return post ? toPublic(post) : null;
});

/** Same category first, then the newest, never the post itself. */
export async function relatedPosts(post: { id: string; category: string }, take = 3): Promise<PostCard[]> {
  const same = await prisma.blogPost.findMany({
    where: { ...publishedWhere(), category: post.category, id: { not: post.id } },
    orderBy: { publishedAt: "desc" },
    take,
    select: CARD_SELECT,
  });
  if (same.length >= take) return same.map(toCard);
  const others = await prisma.blogPost.findMany({
    where: { ...publishedWhere(), id: { notIn: [post.id, ...same.map((entry) => entry.id)] } },
    orderBy: { publishedAt: "desc" },
    take: take - same.length,
    select: CARD_SELECT,
  });
  return [...same, ...others].map(toCard);
}

/** Every live, indexable post in full — for the sitemap, RSS and llms-full.txt. */
export async function allPublishedPosts(): Promise<PublicPost[]> {
  const posts = await prisma.blogPost.findMany({
    where: publishedWhere(),
    orderBy: { publishedAt: "desc" },
  });
  return posts.map(toPublic);
}
