"use client";

import Link from "next/link";
import { useState } from "react";
import { Article, ArrowSquareOut } from "@phosphor-icons/react";
import { Button, EmptyState } from "@/components/ui";
import { ErrorNote, Panel } from "../_components/bits";
import { shortDate } from "../_components/date-input";
import { ListFilter, matches } from "../_components/list-filter";
import { useAdminAction } from "../_components/use-admin-action";

export interface BlogRow {
  id: string;
  slug: string;
  title: string;
  category: string;
  focusKeyword: string;
  state: "LIVE" | "SCHEDULED" | "DRAFT";
  publishedAt: string | null;
  updatedAt: string;
  score: number;
  noindex: boolean;
}

const STATE_STYLE: Record<BlogRow["state"], string> = {
  LIVE: "bg-normal/15 text-normal",
  SCHEDULED: "bg-sunken [.bg-sunken_&]:bg-surface text-ink",
  DRAFT: "bg-sunken [.bg-sunken_&]:bg-surface text-ink-muted",
};

export function scoreTone(score: number): string {
  return score >= 80 ? "text-normal" : score >= 55 ? "text-accent-500" : "text-warning";
}

export function BlogList({ posts }: { posts: BlogRow[] }) {
  const { run, busy, error } = useAdminAction();
  const [query, setQuery] = useState("");
  const shown = posts.filter((post) => matches(query, post.title, post.category, post.focusKeyword, post.slug));

  if (posts.length === 0) {
    return (
      <EmptyState icon={<Article size={24} weight="light" />}>
        No posts yet. Start with a high-intent guide: a price guide, a “near me” checklist or a how-to.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-3">
      <ErrorNote>{error}</ErrorNote>
      <ListFilter value={query} onChange={setQuery} placeholder="Find a post" count={shown.length} />
      {shown.map((post) => (
        <Panel key={post.id} className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${STATE_STYLE[post.state]}`}>
                  {post.state === "LIVE" ? "Live" : post.state === "SCHEDULED" ? "Scheduled" : "Draft"}
                </span>
                {post.noindex ? (
                  <span className="rounded-full bg-sunken [.bg-sunken_&]:bg-surface px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-ink-muted">
                    Hidden from search
                  </span>
                ) : null}
                <span className="text-xs text-ink-muted">{post.category}</span>
              </div>
              <Link href={`/admin/blog/${post.id}`} className="mt-1.5 block font-semibold text-ink hover:underline underline-offset-4">
                {post.title}
              </Link>
              <p className="mt-0.5 text-xs text-ink-muted">
                /blog/{post.slug}
                {post.focusKeyword ? ` · keyword “${post.focusKeyword}”` : ""} ·{" "}
                {post.publishedAt ? `${post.state === "SCHEDULED" ? "goes live" : "published"} ${shortDate(post.publishedAt)}` : "not published"} · edited{" "}
                {shortDate(post.updatedAt)}
              </p>
            </div>
            <div className="text-right">
              <p className={`font-display text-2xl font-extrabold tracking-[-0.02em] tabular-nums ${scoreTone(post.score)}`} data-numeric>
                {post.score}
              </p>
              <p className="text-[10px] uppercase tracking-[0.14em] text-ink-muted">SEO score</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
            <Link
              href={`/admin/blog/${post.id}`}
              className="inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold text-ink bg-sunken transition ease-glam hover:bg-line [.bg-sunken_&]:bg-surface [.bg-sunken_&]:hover:bg-line"
            >
              Edit
            </Link>
            {post.state === "LIVE" ? (
              <a
                href={`/blog/${post.slug}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-ink bg-sunken hover:bg-line [.bg-sunken_&]:bg-surface"
              >
                View <ArrowSquareOut size={14} aria-hidden />
              </a>
            ) : null}
            <Button
              variant="secondary"
              disabled={busy === post.id}
              onClick={() =>
                run(post.id, `/api/admin/blog/${post.id}`, "PATCH", {
                  status: post.state === "DRAFT" ? "PUBLISHED" : "DRAFT",
                })
              }
            >
              {post.state === "DRAFT" ? "Publish" : "Unpublish"}
            </Button>
            <Button
              variant="ghost"
              disabled={busy === post.id}
              onClick={() => {
                if (window.confirm(`Delete “${post.title}”? Its URL will stop working.`)) {
                  void run(post.id, `/api/admin/blog/${post.id}`, "DELETE");
                }
              }}
            >
              Delete
            </Button>
          </div>
        </Panel>
      ))}
    </div>
  );
}
