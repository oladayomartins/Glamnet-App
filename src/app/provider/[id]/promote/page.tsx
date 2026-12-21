import Link from "next/link";
import { notFound } from "next/navigation";
import { Megaphone } from "@phosphor-icons/react/dist/ssr";
import { EmptyState, Pill, SectionTitle } from "@/components/ui";
import { formatDay, formatMoney } from "@/lib/format";
import { PROMOTION_WHERE, promotionState, type PromotionKey } from "@/lib/domain/promotions";
import { abandonPromotionCheckout, confirmPromotion, vendorPromotionOverview } from "@/lib/server/promotions";
import { requireVendorPage } from "../access";
import { BuyPromotion } from "./buy-promotion";

export const dynamic = "force-dynamic";

export const metadata = { title: "Promote" };

const STATE_LABEL = {
  PENDING: "Awaiting payment",
  SCHEDULED: "Booked",
  LIVE: "Live",
  ENDED: "Ended",
  EXPIRED: "Not paid",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
} as const;

/**
 * Paid promotions, from the vendor's side: what is on sale in their city,
 * how many slots are left, and what they have bought.
 *
 * Payment happens in the page; once the card form succeeds (or a bank sends
 * the vendor back) it comes here with ?paid=, and backing out with
 * ?cancelled=. The paid case is confirmed against Stripe on the spot rather
 * than trusting the URL, so the page shows the truth even if the webhook is
 * still on its way.
 */
export default async function PromotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string; cancelled?: string }>;
}) {
  const { id } = await params;
  const { paid, cancelled } = await searchParams;
  const viewer = await requireVendorPage(id, `/provider/${id}/promote`);
  const isOwner = viewer.providerId === id;

  let notice: { tone: "positive" | "neutral"; text: string } | null = null;
  if (paid && isOwner) {
    const result = await confirmPromotion(paid).catch(() => "PENDING" as const);
    notice =
      result === "PAID"
        ? { tone: "positive", text: "Payment received. Your promotion is booked — see the dates below." }
        : result === "EXPIRED"
          ? { tone: "neutral", text: "That checkout ran out before it was paid, so nothing was charged." }
          : result === "REFUNDED"
            ? {
                tone: "neutral",
                text: "Your payment came through after the slot hold ran out, so we've refunded it in full. Please try again.",
              }
            : { tone: "neutral", text: "We're waiting for Stripe to confirm your payment. Refresh in a minute." };
  } else if (cancelled && isOwner) {
    const result = await abandonPromotionCheckout(id, cancelled);
    notice =
      result === "PAID"
        ? { tone: "positive", text: "Your payment had already gone through, so your promotion is booked — see the dates below." }
        : { tone: "neutral", text: "Checkout cancelled. Nothing was charged." };
  }

  const overview = await vendorPromotionOverview(id);
  if (!overview) notFound();
  const now = new Date();

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/provider/${id}/settings`} className="inline-flex min-h-11 items-center text-sm text-ink-muted hover:text-ink">
          ← Profile &amp; settings
        </Link>
        <h1 className="font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.25rem]">Promote your storefront</h1>
        <p className="mt-3 max-w-2xl text-[15px] text-ink-muted">
          Pay once to be seen first, for a set number of days. No subscription and nothing renews on its own. Clients
          see promoted spots marked <span className="font-semibold text-ink">Sponsored</span>.
        </p>
      </div>

      {notice ? (
        <p
          role="status"
          className={`rounded-glam px-4 py-3 text-sm ${
            notice.tone === "positive" ? "bg-normal-soft text-normal-ink ring-1 ring-normal/25" : "bg-sunken text-ink ring-1 ring-line"
          }`}
        >
          {notice.text}
        </p>
      ) : null}

      {overview.testMode ? (
        <p className="rounded-glam bg-sunken px-4 py-3 text-sm text-warning ring-1 ring-line">
          Test mode: payments aren&rsquo;t connected on this site, so promotions are booked without a charge.
        </p>
      ) : null}

      <section className="space-y-3">
        <SectionTitle hint={overview.city ? `Prices and slots for ${overview.city}` : undefined}>On sale</SectionTitle>
        {!overview.isLive ? (
          <EmptyState icon={<Megaphone size={24} weight="light" />}>
            Promotions open up once you&rsquo;re Portfolio checked — 4 photos of your own work, your
            Instagram or TikTok, and your bank linked — or hold the Verified badge.
          </EmptyState>
        ) : overview.offers.length === 0 ? (
          <EmptyState icon={<Megaphone size={24} weight="light" />}>
            Nothing is on sale right now. Check back soon.
          </EmptyState>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {overview.offers.map((offer) => (
              <div key={offer.key} className="flex flex-col gap-5 rounded-glam-lg bg-sunken p-5 sm:p-6">
                <div>
                  <p className="inline-flex rounded-full bg-cta px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-on-cta">
                    {PROMOTION_WHERE[offer.key]}
                  </p>
                  <h3 className="mt-3 font-display text-2xl font-extrabold tracking-[-0.03em] text-ink">{offer.name}</h3>
                  <p className="mt-1.5 text-[15px] text-ink-muted">{offer.description}</p>
                  <p data-numeric className="mt-3 text-xs font-medium text-ink">
                    {offer.slotsFree} of {offer.slots} {offer.slots === 1 ? "slot" : "slots"} free now
                    {offer.scope === "CITY" ? ` in ${overview.city}` : " across the UK"}
                    {offer.runningUntil ? ` · yours runs until ${formatDay(offer.runningUntil)}` : ""}
                  </p>
                </div>
                {isOwner ? (
                  <BuyPromotion
                    productKey={offer.key}
                    promoteUrl={`/provider/${id}/promote`}
                    packages={offer.packages}
                    extending={offer.runningUntil !== null}
                    disabled={!overview.isAcceptingWork}
                  />
                ) : null}
              </div>
            ))}
          </div>
        )}
        {overview.isLive && !overview.isAcceptingWork ? (
          <p className="text-sm text-warning">
            You&rsquo;ve paused new bookings, so your profile isn&rsquo;t shown. Turn bookings back on to buy a promotion.
          </p>
        ) : null}
      </section>

      <section className="space-y-3">
        <SectionTitle>Your promotions</SectionTitle>
        {overview.history.length === 0 ? (
          <EmptyState icon={<Megaphone size={24} weight="light" />}>Nothing bought yet.</EmptyState>
        ) : (
          <div className="divide-y divide-line overflow-hidden rounded-glam-lg bg-sunken">
            {overview.history.map((promotion) => {
              const state = promotionState(promotion, now);
              return (
                <div key={promotion.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">
                      {/* The note carries the admin's cancellation detail after
                          " — "; only the product name is the vendor's to see. */}
                      {promotion.note.split(" — ")[0] || PROMOTION_WHERE[promotion.productKey as PromotionKey] || "Promotion"}
                    </p>
                    <p data-numeric className="text-sm text-ink-muted">
                      {promotion.days} days · {formatDay(promotion.startsAt)} → {formatDay(promotion.endsAt)}
                      {promotion.city ? ` · ${promotion.city}` : ""} · {formatMoney(promotion.amountMinor)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {state === "PENDING" && isOwner ? (
                      // A card form closed mid-way leaves the slot held; this
                      // lets it go now rather than when the hold runs out.
                      <Link
                        href={`/provider/${id}/promote?cancelled=${encodeURIComponent(promotion.id)}`}
                        className="tap-44 text-xs text-ink-muted underline hover:text-ink"
                      >
                        Release
                      </Link>
                    ) : null}
                    <Pill tone={state === "LIVE" || state === "SCHEDULED" ? "positive" : "neutral"}>{STATE_LABEL[state]}</Pill>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
