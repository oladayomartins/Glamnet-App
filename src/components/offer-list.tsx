"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Lightning, MapPin, Star } from "@phosphor-icons/react";
import { GlamImage } from "@/components/glam-image";
import { MenuPreview, type MenuPreviewItem } from "@/components/menu-preview";
import { formatCustomerDayTime, formatDuration, formatMoney } from "@/lib/format";
import { ukDateString } from "@/lib/domain/uk-time";

export interface OfferRow {
  providerId: string;
  providerName: string;
  /** Storefront handle: where the booking is made. */
  slug: string;
  /** Bookable services on the vendor's menu, the shown one included. */
  serviceCount?: number;
  /** A few more services from their menu, listed under the details. */
  otherServices?: MenuPreviewItem[];
  /** "1.5 mi away", or null when the search had no postcode to measure from. */
  distanceLabel?: string | null;
  avatarUrl: string;
  rating: number;
  reviewCount: number;
  city: string;
  sector: string;
  serviceId: string;
  serviceName: string;
  durationMinutes: number;
  reservedMinutes: number;
  /** ISO, because this crosses the server boundary. */
  startAt: string;
  bookingType: string;
  totalMinor: number;
  emergencySurchargeMinor: number;
  serviceLocation?: "VENDOR_PREMISES" | "CUSTOMER_ADDRESS";
  /** A paid top-of-search placement: shown first and labelled as such. */
  sponsored?: boolean;
}

/**
 * The results list (§C-02), as a set of offers to choose between.
 *
 * Each row is a marketplace listing with a bookable slot attached: the vendor
 * side opens their storefront to look around first, and the slot side picks
 * that person, that real start time and the price it actually costs. The
 * choice stays visible in a bar at the bottom until it is confirmed.
 *
 * The prices are not estimates. Each came from the same pricing engine the
 * booking uses, at that row's own start time, so a row inside the emergency
 * window shows the surcharge in its total and says so — the customer sees the
 * classification and the real figure before they commit to anything, which is
 * the whole point of the rule.
 */
export function OfferList({ offers }: { offers: OfferRow[] }) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [going, setGoing] = useState(false);

  const selected = offers.find((offer) => offer.providerId === selectedId);

  const confirm = () => {
    if (!selected) return;
    setGoing(true);
    // This vendor, this slot: their own booking sheet, opened on the day with
    // this time picked, at the same price shown here. The time is a claim,
    // not a decision — that sheet only offers slots that are still free, and
    // the server re-prices the booking before anything is authorised.
    const direct = new URLSearchParams({
      via: "directory",
      book: selected.serviceId,
      day: ukDateString(new Date(selected.startAt)),
      where: selected.serviceLocation ?? "VENDOR_PREMISES",
      time: selected.startAt,
    });
    router.push(`/pro/${selected.slug}?${direct.toString()}`);
  };

  return (
    <div className={selected ? "pb-[calc(7rem+var(--glam-consent-h,0px))]" : undefined}>
      <ul className="space-y-3">
        {offers.map((offer) => {
          const isSelected = offer.providerId === selectedId;
          const isEmergency = offer.bookingType === "EMERGENCY";
          const profileHref = `/pro/${offer.slug}?via=directory`;
          const others = offer.otherServices ?? [];
          // Beyond the matched service and the ones listed on the card.
          const notListed = Math.max(0, (offer.serviceCount ?? 1) - 1 - others.length);

          const details = (
            <>
              {offer.avatarUrl ? (
                <GlamImage
                  src={offer.avatarUrl}
                  alt=""
                  width={128}
                  height={128}
                  className="h-16 w-16 shrink-0 rounded-glam object-cover sm:h-20 sm:w-20"
                />
              ) : (
                <span
                  aria-hidden
                  className="flex h-16 w-16 shrink-0 items-center justify-center rounded-glam bg-cta font-display text-xl font-extrabold tracking-[-0.02em] text-on-cta sm:h-20 sm:w-20 sm:text-2xl"
                >
                  {offer.providerName
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((part) => part[0]?.toUpperCase())
                    .join("")}
                </span>
              )}

              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-display text-[17px] font-bold tracking-[-0.01em] text-ink group-hover:underline sm:text-lg">
                    {offer.providerName}
                  </span>
                  {offer.sponsored ? (
                    <span className="rounded-full bg-sunken px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink-muted ring-1 ring-line">
                      Sponsored
                    </span>
                  ) : null}
                  {/* No rating until someone has given one. "4.9 (0)" is a
                      default dressed up as a score, and a customer who
                      notices stops believing the real ones too. */}
                  {offer.reviewCount === 0 ? (
                    <span className="rounded-full bg-accent-100 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-accent-700">
                      New
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-xs text-ink-muted" data-numeric>
                      <Star size={11} weight="fill" className="text-accent-500" aria-hidden />
                      {offer.rating.toFixed(1)} ({offer.reviewCount})
                    </span>
                  )}
                </span>

                <span className="mt-0.5 block truncate text-sm text-ink">{offer.serviceName}</span>

                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
                  <span className="flex items-center gap-1">
                    <MapPin size={11} weight="light" aria-hidden />
                    {offer.distanceLabel ? (
                      <span data-numeric className="font-semibold text-ink">
                        {offer.distanceLabel} ·
                      </span>
                    ) : null}
                    {offer.city} · {offer.sector}
                  </span>
                  <span aria-hidden>·</span>
                  <span data-numeric>{formatDuration(offer.durationMinutes)} +15m</span>
                </span>

                {/* The way into the vendor's own page — portfolio, reviews and
                    the rest of their menu — which is what a marketplace result
                    is for before anyone commits to a slot. */}
                <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-accent-700">
                  View profile
                  <ArrowRight size={11} weight="bold" aria-hidden />
                </span>
              </span>
            </>
          );

          return (
            <li key={offer.providerId}>
              <div
                // Phones: photo and details side by side, the bookable slot
                // on its own row underneath, so neither is squeezed.
                className={`rounded-glam-lg bg-sunken p-4 transition duration-[180ms] ease-glam sm:p-5 ${
                  isSelected ? "ring-2 ring-ink" : "ring-1 ring-transparent hover:ring-line"
                }`}
              >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                <Link href={profileHref} className="group flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
                  {details}
                </Link>

                <button
                  type="button"
                  onClick={() => setSelectedId(isSelected ? null : offer.providerId)}
                  aria-pressed={isSelected}
                  aria-label={`Book ${offer.providerName}, ${offer.serviceName}, ${formatCustomerDayTime(offer.startAt)}, ${formatMoney(offer.totalMinor)}`}
                  className={`flex flex-wrap items-baseline justify-between gap-x-3 rounded-glam-lg bg-surface px-4 py-3 text-left transition duration-[180ms] ease-glam active:scale-[0.99] sm:block sm:min-w-44 sm:shrink-0 sm:px-5 sm:py-3.5 sm:text-right ${
                    isSelected ? "ring-2 ring-ink" : "ring-1 ring-transparent hover:ring-ink"
                  }`}
                >
                  {/* The soonest this person can actually come, and the real
                      price of that slot. */}
                  <span
                    data-numeric
                    className={`block text-xs font-semibold ${isEmergency ? "text-emergency-ink" : "text-normal-ink"}`}
                  >
                    {isEmergency ? (
                      <span className="inline-flex items-center gap-1">
                        <Lightning size={11} weight="fill" aria-hidden />
                        {formatCustomerDayTime(offer.startAt)}
                      </span>
                    ) : (
                      formatCustomerDayTime(offer.startAt)
                    )}
                  </span>
                  <span data-numeric className="block font-display text-2xl font-extrabold tracking-[-0.02em] text-ink sm:mt-1">
                    {formatMoney(offer.totalMinor)}
                  </span>
                  {offer.emergencySurchargeMinor > 0 ? (
                    <span data-numeric className="block text-[11px] font-semibold text-emergency-ink">
                      incl. {formatMoney(offer.emergencySurchargeMinor)} emergency rate
                    </span>
                  ) : (
                    <span className="block text-[11px] text-ink-muted">all in</span>
                  )}
                  <span
                    className={`mt-0 inline-flex min-h-8 items-center rounded-full px-3 text-xs font-bold sm:mt-2 ${
                      isSelected ? "bg-surface text-ink ring-1 ring-ink" : "bg-cta text-on-cta"
                    }`}
                  >
                    {isSelected ? "Selected" : "Book this time"}
                  </span>
                </button>
              </div>

                {/* The rest of what they do, under the offer rather than
                    inside its link, so each service is its own way in. */}
                {others.length > 0 ? (
                  <div className="mt-4 border-t border-line pt-4">
                    <MenuPreview slug={offer.slug} services={others} moreCount={notListed} />
                  </div>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {/* The choice stays on screen until it is acted on, rather than being
          remembered only by a highlight halfway up a scrolled list. */}
      {selected ? (
        <div data-action-bar className="safe-bottom fixed inset-x-0 bottom-[var(--glam-consent-h,0px)] transition-[bottom] duration-[180ms] z-30 border-t border-line bg-surface/95 backdrop-blur">
          <div className="mx-auto flex w-full max-w-[var(--glam-page-max)] items-center justify-between gap-4 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">
                {selected.providerName} · {selected.serviceName}
              </p>
              <p className="truncate text-xs text-ink-muted" data-numeric>
                {formatCustomerDayTime(selected.startAt)} ·{" "}
                {formatMoney(selected.totalMinor)}
                {selected.emergencySurchargeMinor > 0
                  ? " · emergency rate applies"
                  : ""}
              </p>
            </div>

            <button
              type="button"
              onClick={confirm}
              disabled={going}
              className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-6 text-sm font-bold transition duration-[180ms] ease-glam active:scale-[0.98] disabled:opacity-60 ${
                selected.bookingType === "EMERGENCY"
                  ? "bg-emergency text-on-emergency"
                  : "bg-metal text-metal-ink"
              }`}
            >
              {going ? "Opening…" : "Continue"}
              <ArrowRight size={15} weight="bold" aria-hidden />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
