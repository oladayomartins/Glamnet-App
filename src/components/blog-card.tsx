import Link from "next/link";
import { BlogCover } from "@/components/blog-cover";
import type { PostCard } from "@/lib/server/blog";

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });

export function formatPostDate(date: Date): string {
  return DATE.format(date);
}

/**
 * A post in a list: cover, category, title, standfirst and reading time.
 * Photo first with no box around it; `featured` lays the lead story out wide,
 * cover beside the text, for the top of the guides index.
 */
export function BlogCard({ post, priority, featured }: { post: PostCard; priority?: boolean; featured?: boolean }) {
  return (
    <article className="group h-full">
      <Link
        href={`/blog/${post.slug}`}
        className={featured ? "grid h-full gap-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] md:items-center md:gap-10" : "flex h-full flex-col"}
      >
        <div className="overflow-hidden rounded-glam-lg bg-sunken">
          <BlogCover
            src={post.coverImageUrl}
            alt={post.coverImageAlt || post.title}
            width={featured ? 1200 : 720}
            height={featured ? 675 : 405}
            sizes={featured ? "(max-width: 768px) 100vw, 60vw" : "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"}
            className="block aspect-[16/9] w-full object-cover transition duration-300 ease-glam group-hover:scale-[1.03]"
            priority={priority}
          />
        </div>
        <div className={featured ? "flex flex-col" : "flex flex-1 flex-col pt-4"}>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">{post.category}</p>
          {featured ? (
            <h2 className="mt-3 font-display text-[1.75rem] font-extrabold leading-[1.05] tracking-[-0.03em] text-ink group-hover:underline group-hover:underline-offset-4 sm:text-[2.25rem]">
              {post.title}
            </h2>
          ) : (
            <h3 className="mt-2 font-display text-lg font-bold leading-snug tracking-[-0.01em] text-ink group-hover:underline group-hover:underline-offset-4">
              {post.title}
            </h3>
          )}
          {post.excerpt ? (
            <p className={featured ? "mt-3 line-clamp-4 text-base text-ink-muted" : "mt-2 line-clamp-3 text-sm text-ink-muted"}>{post.excerpt}</p>
          ) : null}
          <p className={`${featured ? "mt-5" : "mt-auto pt-3"} text-xs text-ink-muted`}>
            <time dateTime={post.publishedAt.toISOString()}>{formatPostDate(post.publishedAt)}</time> · {post.minutes} min read
          </p>
        </div>
      </Link>
    </article>
  );
}
