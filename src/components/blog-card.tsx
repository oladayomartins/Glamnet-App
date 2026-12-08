import Link from "next/link";
import { GlamImage } from "@/components/glam-image";
import type { PostCard } from "@/lib/server/blog";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });

export function formatPostDate(date: Date): string {
  return DATE.format(date);
}

/** A post in a list: cover, category, title, standfirst and reading time. */
export function BlogCard({ post, priority }: { post: PostCard; priority?: boolean }) {
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-glam-lg border border-line bg-surface transition hover:border-accent-500/60">
      <Link href={`/blog/${post.slug}`} className="flex h-full flex-col">
        <GlamImage
          src={post.coverImageUrl}
          alt={post.coverImageAlt || post.title}
          width={720}
          height={405}
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
          className="block aspect-[16/9] w-full object-cover"
          priority={priority}
        />
        <div className="flex flex-1 flex-col p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent-700">{post.category}</p>
          <h3 className="mt-2 font-display text-lg font-semibold leading-snug text-ink group-hover:text-accent-700">{post.title}</h3>
          {post.excerpt ? <p className="mt-2 line-clamp-3 text-sm text-ink-muted">{post.excerpt}</p> : null}
          <p className="mt-auto pt-4 text-xs text-ink-muted">
            <time dateTime={post.publishedAt.toISOString()}>{formatPostDate(post.publishedAt)}</time> · {post.minutes} min read
          </p>
        </div>
      </Link>
    </article>
  );
}
