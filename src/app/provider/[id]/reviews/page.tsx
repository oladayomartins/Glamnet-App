import Link from "next/link";
import { notFound } from "next/navigation";
import { Star } from "@phosphor-icons/react/dist/ssr";
import { prisma } from "@/lib/server/prisma";
import { listVendorReviews } from "@/lib/server/reviews";
import { EmptyState, SectionTitle } from "@/components/ui";
import { ReviewReplyForm } from "@/components/review-reply-form";
import { formatDay } from "@/lib/format";
import { requireVendorPage } from "../access";

export const dynamic = "force-dynamic";

/**
 * The vendor's reviews: every rating and comment clients have left, with a
 * public reply under each. Replies show on the storefront beneath the review.
 */
export default async function VendorReviewsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const viewer = await requireVendorPage(id, `/provider/${id}/reviews`);
  const provider = await prisma.provider.findUnique({ where: { id }, select: { id: true, name: true, slug: true } });
  if (!provider) notFound();

  const reviews = await listVendorReviews(id);
  const isOwner = viewer.providerId === id;
  const average = reviews.length ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length : 0;
  const counts = [5, 4, 3, 2, 1].map((stars) => ({
    stars,
    count: reviews.filter((review) => review.rating === stars).length,
  }));
  const unanswered = reviews.filter((review) => review.note && !review.reply).length;

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/provider/${id}/settings`} className="inline-flex min-h-11 items-center text-sm text-ink-muted hover:text-ink">
          ← Profile &amp; settings
        </Link>
        <h1 className="mt-2 font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">Reviews</h1>
        <p className="mt-3 text-[15px] text-ink-muted">
          What clients said after their appointments.{" "}
          {provider.slug ? (
            <Link href={`/pro/${provider.slug}#reviews`} className="font-semibold text-ink underline-offset-4 hover:underline">
              See them on your storefront →
            </Link>
          ) : null}
        </p>
      </div>

      {reviews.length === 0 ? (
        <EmptyState icon={<Star size={24} weight="light" />}>
          No reviews yet. Clients are asked to rate you after each appointment, and their reviews appear here.
        </EmptyState>
      ) : (
        <>
          <div className="on-dark grid gap-6 rounded-glam-lg bg-black p-6 ring-1 ring-line sm:grid-cols-[auto_1fr] sm:items-center sm:gap-10 sm:p-8">
            <div>
              <p className="font-display text-7xl font-extrabold leading-none tracking-[-0.045em] text-ink" data-numeric>
                {average.toFixed(1)}
              </p>
              <span className="mt-3 flex gap-1" aria-hidden>
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    size={18}
                    weight={star <= Math.round(average) ? "fill" : "light"}
                    className={star <= Math.round(average) ? "text-accent-500" : "text-ink-muted"}
                  />
                ))}
              </span>
              <p className="mt-2 text-sm text-ink-muted">
                {reviews.length} {reviews.length === 1 ? "review" : "reviews"}
              </p>
            </div>
            <ul className="space-y-1.5">
              {counts.map(({ stars, count }) => (
                <li key={stars} className="flex items-center gap-2 text-xs text-ink-muted">
                  <span className="w-6 text-right" data-numeric>{stars}★</span>
                  <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-sunken">
                    <span
                      className="block h-full rounded-full bg-accent-500"
                      style={{ width: `${(count / reviews.length) * 100}%` }}
                    />
                  </span>
                  <span className="w-6" data-numeric>{count}</span>
                </li>
              ))}
            </ul>
          </div>

          <section>
            <SectionTitle hint={isOwner && unanswered > 0 ? `${unanswered} waiting for a reply` : undefined}>
              All reviews
            </SectionTitle>
            <ul className="space-y-3">
              {reviews.map((review) => (
                <li key={review.id}>
                  <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span className="flex items-center gap-3">
                        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-cta font-display text-sm font-extrabold text-on-cta" aria-hidden>
                          {initials(review.client)}
                        </span>
                        <span className="min-w-0">
                          <span className="block font-display text-[17px] font-bold tracking-[-0.01em] text-ink">{review.client}</span>
                          <span className="mt-0.5 flex gap-0.5" aria-label={`${review.rating} out of 5`}>
                            {[1, 2, 3, 4, 5].map((star) => (
                              <Star
                                key={star}
                                size={14}
                                weight={star <= review.rating ? "fill" : "light"}
                                className={star <= review.rating ? "text-accent-500" : "text-ink-muted/50"}
                                aria-hidden
                              />
                            ))}
                          </span>
                        </span>
                      </span>
                      <Link href={`/bookings/${review.id}`} className="text-xs text-ink-muted underline-offset-4 hover:text-ink hover:underline">
                        {review.services.join(" + ")} · {formatDay(review.at)}
                      </Link>
                    </div>
                    {review.note ? (
                      <p className="mt-4 whitespace-pre-line text-[17px] leading-relaxed text-ink">{review.note}</p>
                    ) : (
                      <p className="mt-4 text-sm text-ink-muted">A rating without a comment.</p>
                    )}
                    {isOwner ? (
                      <ReviewReplyForm bookingId={review.id} initialReply={review.reply} />
                    ) : review.reply ? (
                      <p className="mt-4 rounded-glam-lg border-l-4 border-ink bg-surface p-4 text-sm text-ink sm:p-5">{review.reply}</p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

/** Up to two initials for the client's avatar circle. */
function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}
