import type { Metadata } from "next";
import Link from "next/link";
import { MapPinArea } from "@phosphor-icons/react/dist/ssr";
import { nearestCoveredArea, searchableAreas } from "@/lib/server/search";
import { searchOffers, searchUnverifiedVendors, type UnverifiedMatch } from "@/lib/server/offers";
import { GlamImage } from "@/components/glam-image";
import { VerifiedBadge } from "@/components/verified-badge";
import { formatMoney } from "@/lib/format";
import { promotedProviderIds } from "@/lib/server/promotions";
import { rotate } from "@/lib/domain/promotions";
import { EmptyState } from "@/components/ui";
import { OfferList, type OfferRow } from "@/components/offer-list";
import { MenuPreview } from "@/components/menu-preview";
import { SearchFilters } from "@/components/search-filters";
import { TrackEvent } from "@/components/analytics";
import { serviceItem } from "@/lib/analytics";
import { listCategories } from "@/lib/server/categories";
import { DEFAULT_SORT, SORT_OPTIONS, formatDistanceAway, parseRadius, parseSort, sortOffers } from "@/lib/domain/search-sort";
import { outwardCode } from "@/lib/domain/postcode";

export const dynamic = "force-dynamic";

/**
 * A service search is a landing page in its own right — "knotless braids"
 * should arrive here — so a plain `?q=` search is indexable under its own
 * title. Any further filter (postcode, price, date…) makes a near-duplicate
 * of that page, so those stay out of the index but are still followed.
 */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const filtered = Object.entries(params).some(([key, value]) => key !== "q" && value);
  const service = q ? q.replace(/\b\w/g, (letter) => letter.toUpperCase()) : "";
  return {
    title: q ? `${service} near you — compare prices & book` : "Find and book a beauty service",
    description: q
      ? `Book ${q} with verified Black and Asian beauty vendors across the UK. Compare real start times and full prices, and pay only when the service is completed.`
      : "Search braids, silk press, wig installs, bridal makeup, gele, nails and massage. See who is genuinely free near you and the full price before you book.",
    alternates: { canonical: q ? `/search?q=${encodeURIComponent(q)}` : "/search" },
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  };
}

/** How many paid placements can sit above the organic results. */
const SPONSORED_SEARCH_SLOTS = 3;

/**
 * Category & search results (§C-02).
 *
 * Results are offers to choose between, not a directory to browse: one person,
 * one real start time, and the price that time actually costs, sorted by who
 * can come soonest. Every figure is computed server-side by the same pricing
 * engine the booking uses, so a row inside the emergency window shows its
 * surcharge here rather than surprising the customer at checkout.
 *
 * Each result is also a listing, as on any marketplace: the vendor's photo and
 * name open their storefront (portfolio, reviews, full menu), and the time and
 * price on the right book that exact slot in one tap.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    location?: string;
    maxPrice?: string;
    minRating?: string;
    availableToday?: string;
    date?: string;
    at?: string;
    tags?: string;
    sort?: string;
    radius?: string;
  }>;
}) {
  const params = await searchParams;
  const q = params.q ?? "";
  const location = params.location ?? "";
  const maxPrice = params.maxPrice ?? "";
  const minRating = params.minRating ?? "";
  const availableToday = params.availableToday === "1";
  const date = params.date ?? "";
  const at = params.at ?? "";
  // Repeated as one comma-separated parameter so a filtered search stays a
  // link someone can send.
  const tags = (params.tags ?? "").split(",").filter(Boolean);
  // Distance needs a point to measure from, which only a postcode gives —
  // a town name covers too much ground to say how far anyone is.
  const hasPlace = Boolean(location && outwardCode(location));
  const radiusMiles = hasPlace ? parseRadius(params.radius) : undefined;
  const requestedSort = parseSort(params.sort);
  const sort = requestedSort === "distance" && !hasPlace ? "soonest" : requestedSort;

  const [offers, areas, promoted, unverifiedAll, categories] = await Promise.all([
    searchOffers({
      query: q,
      location,
      maxPriceMinor: maxPrice ? Number(maxPrice) : undefined,
      minRating: minRating ? Number(minRating) : undefined,
      availableToday,
      date: date || undefined,
      at: at || undefined,
      amenities: tags,
      radiusMiles,
    }),
    searchableAreas(),
    promotedProviderIds("SEARCH_TOP"),
    searchUnverifiedVendors({ query: q, location, amenities: tags, radiusMiles }),
    listCategories(),
  ]);
  // Prices are the vendor's "from" price, so the price cap still applies.
  // Times aren't known here — they're picked on the vendor's own page.
  const unverified = unverifiedAll.filter((vendor) => !maxPrice || vendor.fromMinor <= Number(maxPrice));

  // Paid top-of-search: up to three vendors who bought it AND genuinely
  // match this search, lifted to the top and labelled Sponsored. Buying it
  // never puts a vendor into results they wouldn't otherwise be in. Equal
  // buyers take turns at the very top.
  const sponsoredIds = new Set(
    rotate(
      offers.filter((offer) => promoted.has(offer.providerId)).map((offer) => offer.providerId),
      SPONSORED_SEARCH_SLOTS,
    ),
  );
  // Sponsored placements stay on top whatever the sort; the customer's
  // chosen order applies to everyone else.
  const ordered = [
    ...offers.filter((offer) => sponsoredIds.has(offer.providerId)),
    ...sortOffers(
      offers.filter((offer) => !sponsoredIds.has(offer.providerId)),
      sort,
    ),
  ];

  const rows: OfferRow[] = ordered.map((offer) => ({
    providerId: offer.providerId,
    providerName: offer.providerName,
    slug: offer.slug,
    serviceCount: offer.serviceCount,
    otherServices: offer.otherServices,
    distanceLabel: offer.distanceKm === null ? null : formatDistanceAway(offer.distanceKm),
    avatarUrl: offer.avatarUrl,
    rating: offer.rating,
    reviewCount: offer.reviewCount,
    city: offer.city,
    sector: offer.sector,
    serviceId: offer.serviceId,
    serviceName: offer.serviceName,
    durationMinutes: offer.durationMinutes,
    reservedMinutes: offer.reservedMinutes,
    hubId: offer.hubId,
    startAt: offer.startAt.toISOString(),
    bookingType: offer.bookingType,
    totalMinor: offer.totalMinor,
    emergencySurchargeMinor: offer.emergencySurchargeMinor,
    bookingRoute: offer.bookingRoute,
    serviceLocation: offer.serviceLocation,
    sponsored: sponsoredIds.has(offer.providerId),
  }));

  // "Nearest area" only answers a search that was narrowed by place. With no
  // location the problem is the service, not the area, and naming a city
  // read as if the search had been about it.
  const nearest = rows.length === 0 && location ? await nearestCoveredArea(location) : null;
  const cities = [...new Set(areas.map((area) => area.city))].sort();

  // One key per distinct result set, so refreshing the same search is not a
  // second search.
  const searchKey = JSON.stringify([q, location, maxPrice, minRating, availableToday, date, at, radiusMiles]);

  // Every link on the page that changes one thing keeps the rest of the search.
  const searchHref = (change: Record<string, string>) => {
    const next = new URLSearchParams();
    const current: Record<string, string> = {
      q,
      location,
      date,
      at,
      maxPrice,
      minRating,
      availableToday: availableToday ? "1" : "",
      tags: tags.join(","),
      radius: radiusMiles ? String(radiusMiles) : "",
      sort: requestedSort === DEFAULT_SORT ? "" : requestedSort,
      ...change,
    };
    for (const [key, value] of Object.entries(current)) if (value) next.set(key, value);
    const query = next.toString();
    return query ? `/search?${query}` : "/search";
  };
  const activeCategory = categories.find((category) => category.name.toLowerCase() === q.trim().toLowerCase());
  const sortLabel = SORT_OPTIONS.find((option) => option.value === sort)?.label.toLowerCase() ?? "best match";

  return (
    <div data-page-width="wide">
      {q || location ? (
        // results_count of 0 is the one to watch: demand with no supply.
        <TrackEvent
          name="search"
          dedupeKey={searchKey}
          params={{ search_term: q, search_location: location || undefined, results_count: rows.length }}
        />
      ) : null}
      {rows.length > 0 ? (
        <TrackEvent
          name="view_item_list"
          dedupeKey={searchKey}
          params={{
            item_list_id: "search_results",
            item_list_name: "Search results",
            items: rows.slice(0, 20).map((row, index) => ({
              ...serviceItem({
                id: row.serviceId,
                name: row.serviceName,
                priceMinor: row.totalMinor,
                vendor: row.providerName,
                city: row.city,
              }),
              index,
            })),
          }}
        />
      ) : null}
      <div className="mb-4">
        <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-ink">
          {q ? `“${q}”` : "Beauty vendors"}
          {location ? ` in ${location}` : " near you"}
        </h1>
        <p className="mt-1 text-[15px] text-ink-muted" data-numeric>
          {rows.length} checked {rows.length === 1 ? "vendor" : "vendors"}
          {q ? " offering this" : " taking bookings"}
          {rows.length > 1 ? ` · sorted by ${sortLabel}` : ""}
          {sponsoredIds.size > 0 ? " · Sponsored vendors pay to be shown at the top" : ""}
        </p>
      </div>

      {/* Browse by category, as on any marketplace: the way in for a
          customer who knows the kind of work but not the word for it. */}
      {categories.length > 0 ? (
        <nav aria-label="Categories" className="-mx-4 mb-3 overflow-x-auto px-4">
          <ul className="flex w-max gap-2">
            <li>
              <Link
                href={searchHref({ q: "" })}
                aria-current={!q ? "page" : undefined}
                className={categoryChipClass(!q)}
              >
                All
              </Link>
            </li>
            {categories.map((category) => {
              const on = activeCategory?.slug === category.slug;
              return (
                <li key={category.slug}>
                  <Link
                    href={searchHref({ q: category.name })}
                    aria-current={on ? "page" : undefined}
                    className={categoryChipClass(on)}
                  >
                    {category.emoji ? <span aria-hidden>{category.emoji}</span> : null}
                    {category.name}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}

      <SearchFilters
        cities={cities}
        hasPlace={hasPlace}
        initial={{
          q,
          location,
          when: date,
          at,
          tags,
          maxPrice,
          minRating,
          availableToday,
          radius: radiusMiles ? String(radiusMiles) : "",
          sort: sort === DEFAULT_SORT ? "" : sort,
        }}
      />

      <div className="pt-5">
        {rows.length === 0 && unverified.length > 0 ? (
          <p className="text-[15px] text-ink-muted">
            No Verified or Portfolio checked vendor matches{q ? ` “${q}”` : ""}
            {location ? ` in ${location}` : ""} with these filters yet — but these vendors do this work.
          </p>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<MapPinArea size={24} weight="light" />}
            title={location ? "Nobody covers that yet" : "Nobody offers that yet"}
            action={
              radiusMiles ? (
                <Link
                  href={searchHref({ radius: "" })}
                  className="inline-flex min-h-11 items-center rounded-full bg-metal px-6 text-sm font-bold text-metal-ink active:scale-[0.98]"
                >
                  Search further away
                </Link>
              ) : nearest ? (
                <Link
                  // Keep what they searched for: the area changes, the service doesn't.
                  href={`/search?${new URLSearchParams({ ...(q ? { q } : {}), location: nearest.city }).toString()}`}
                  className="inline-flex min-h-11 items-center rounded-full bg-metal px-6 text-sm font-bold text-metal-ink active:scale-[0.98]"
                >
                  Try {nearest.city} instead
                </Link>
              ) : q ? (
                <Link
                  href="/search"
                  className="inline-flex min-h-11 items-center rounded-full bg-metal px-6 text-sm font-bold text-metal-ink active:scale-[0.98]"
                >
                  See everyone available
                </Link>
              ) : (
                <Link
                  href="/sign-up"
                  className="inline-flex min-h-11 items-center rounded-full bg-metal px-6 text-sm font-bold text-metal-ink active:scale-[0.98]"
                >
                  Become our first vendor here
                </Link>
              )
            }
          >
            No vetted provider matches{q ? ` “${q}”` : ""}
            {location ? ` ${radiusMiles ? `within ${radiusMiles} ${radiusMiles === 1 ? "mile" : "miles"} of` : "in"} ${location}` : ""} with these filters.
            {nearest ? ` ${nearest.city} is the nearest sector we cover.` : ""}
          </EmptyState>
        ) : (
          <OfferList offers={rows} />
        )}

        {unverified.length > 0 ? <MoreVendors vendors={unverified} /> : null}
      </div>
    </div>
  );
}

function categoryChipClass(on: boolean) {
  return `inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition duration-[180ms] ease-glam ${
    on ? "border-accent-500 bg-accent-100/40 text-ink" : "border-line bg-surface text-ink-muted hover:border-accent-500/60 hover:text-ink"
  }`;
}

/**
 * Vendors who match but are still New (not yet Portfolio checked or
 * Verified). They're kept out of the main results, which feed the
 * broadcast, and booked directly on
 * their own storefront instead — said plainly, with their badge.
 */
function MoreVendors({ vendors }: { vendors: UnverifiedMatch[] }) {
  return (
    <section aria-labelledby="more-vendors" className="mt-10">
      <h2 id="more-vendors" className="font-display text-xl font-bold text-ink">
        More vendors who do this
      </h2>
      <p className="mt-1 max-w-2xl text-sm text-ink-muted">
        New to GLAMNET and still finishing our checks. You book them directly on their page, and your card is
        still only held until you give them your PIN.
      </p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {vendors.map((vendor) => (
          <li
            key={vendor.providerId}
            className="rounded-glam border border-line bg-surface p-3 transition duration-[180ms] ease-glam hover:border-accent-500/60 hover:shadow-card"
          >
            <Link href={`/pro/${vendor.slug}?via=directory`} className="flex items-center gap-3">
              {vendor.avatarUrl ? (
                <GlamImage
                  src={vendor.avatarUrl}
                  alt=""
                  width={112}
                  height={112}
                  className="h-14 w-14 shrink-0 rounded-full object-cover"
                />
              ) : (
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-sunken font-display text-lg font-bold text-ink-muted">
                  {vendor.name.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-semibold text-ink">
                  <span className="truncate">{vendor.name}</span>
                  <VerifiedBadge verified={false} portfolioChecked={vendor.portfolioChecked} />
                </span>
                <span className="block truncate text-sm text-ink">{vendor.serviceName}</span>
                <span className="block truncate text-xs text-ink-muted">
                  {vendor.distanceKm !== null ? (
                    <span data-numeric>{formatDistanceAway(vendor.distanceKm)} · </span>
                  ) : null}
                  {vendor.city} · {vendor.sector} · from <span data-numeric>{formatMoney(vendor.fromMinor)}</span>
                </span>
              </span>
            </Link>
            {vendor.otherServices.length > 0 ? (
              <div className="mt-3 border-t border-line pt-3">
                <MenuPreview
                  slug={vendor.slug}
                  services={vendor.otherServices}
                  moreCount={Math.max(0, vendor.serviceCount - 1 - vendor.otherServices.length)}
                />
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
