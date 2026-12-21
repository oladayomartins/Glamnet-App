import { Fragment } from "react";
import Link from "next/link";
import { VerifiedBadge } from "@/components/verified-badge";
import { MapPin, Star, Storefront } from "@phosphor-icons/react/dist/ssr";
import { listDirectory, workspaceLabel } from "@/lib/server/storefront";
import { listCategories } from "@/lib/server/categories";
import { backfillHubCoordinates, lookupPlace } from "@/lib/server/geo";
import { getSessionUser } from "@/lib/auth/session";
import { AdList } from "@/components/ad-slot";
import { adsForSlot, liveBanners } from "@/lib/server/admin/marketing";
import { deviceClass } from "@/lib/domain/ad-layout";
import { CampaignNotice } from "@/components/campaign-banner";
import { GlamImage } from "@/components/glam-image";
import { EmptyState } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { DEFAULT_RADIUS_MILES, RADIUS_MILES, formatMiles, milesToKm } from "@/lib/domain/postcode";
import { WORKSPACE_FILTERS, parseWorkspaceFilter } from "@/lib/domain/workspace-filter";
import { LocationFilter } from "./location-filter";
import { DirectoryMap } from "./directory-map";

export interface DirectoryQuery {
  hub?: string;
  near?: string;
  radius?: string;
  /** Kind of space, or "comes-to-you" — see workspace-filter.ts. */
  space?: string;
  /** The old ?sector= links keep working. */
  sector?: string;
}

/**
 * The open marketplace directory (Directory §A), UK-wide.
 *
 * /salons covers the whole UK; /[city]/salons is the same view for one city.
 * Category tiles filter it; a postcode (typed, suggested or from the phone's
 * location) sorts it nearest first within a radius, a row of chips narrows it
 * to one kind of space (or vendors who come to you), and a map shows where
 * everyone is — by area only, never by address. Everything is in the URL.
 */
export async function DirectoryView({
  city,
  basePath,
  query,
}: {
  city: string | null;
  basePath: string;
  query: DirectoryQuery;
}) {
  const nearText = (query.near ?? query.sector ?? "").trim().slice(0, 10);

  // Everything that does not depend on the filters is asked for in one round.
  // Areas created before locations were geocoded get their coordinates here,
  // the first time anyone opens the directory — a no-op once done.
  const [categories, place, [campaign], topAds, inlineAds] = await Promise.all([
    listCategories(),
    nearText ? lookupPlace(nearText) : null,
    getSessionUser().then((viewer) => liveBanners(viewer?.role ?? null)),
    adsForSlot("DIRECTORY_TOP", { city }),
    adsForSlot("DIRECTORY_INLINE", { city }),
    backfillHubCoordinates(),
  ]);
  const hub = query.hub ? (categories.find((category) => category.slug === query.hub) ?? null) : null;
  const radiusMiles = RADIUS_MILES.includes(Number(query.radius) as (typeof RADIUS_MILES)[number])
    ? Number(query.radius)
    : DEFAULT_RADIUS_MILES;
  const space = parseWorkspaceFilter(query.space);

  const vendors = await listDirectory({
    city,
    hubName: hub?.name,
    near: place,
    radiusKm: place ? milesToKm(radiusMiles) : null,
    space,
  });
  // The in-list ad sits after the number of cards it asked for, or after the
  // last card on a short list. Phone and computer ads may ask for different
  // spots, so each is placed on its own.
  const inlineAfter = (index: number) =>
    inlineAds.filter((ad) => Math.min(ad.listPosition, vendors.length) === index + 1);

  const hrefWith = (next: { hub?: string | null; space?: string | null }) => {
    const search = new URLSearchParams();
    const hubValue = next.hub === undefined ? hub?.slug : next.hub;
    if (hubValue) search.set("hub", hubValue);
    const spaceValue = next.space === undefined ? space?.slug : next.space;
    if (spaceValue) search.set("space", spaceValue);
    if (place) {
      search.set("near", place.postcode ?? place.outcode);
      search.set("radius", String(radiusMiles));
    }
    const text = search.toString();
    return `${basePath}${text ? `?${text}` : ""}`;
  };

  const where = place ? `near ${place.postcode ?? place.outcode}` : city ? `in ${city}` : "across the UK";

  return (
    <div data-page-width="wide" className="space-y-8 pb-6">
      <header>
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent-700">
          Open marketplace · {city ?? "United Kingdom"}
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-[-0.02em] text-ink sm:text-4xl">
          {hub ? hub.name : "Every salon, chair and studio"}
        </h1>
        <p className="mt-2 max-w-2xl text-[15px] text-ink-muted">
          Independent vendors {where} — see their real work, and look for Portfolio checked and Verified. Choose a category, add your postcode, and book the person
          you actually want.
        </p>
      </header>

      <CampaignNotice campaign={campaign ?? null} />

      {/* --- Category tiles (admins manage the list) --------------------- */}
      <nav
        aria-label="Specialty hubs"
        className={`grid grid-cols-2 gap-3 sm:grid-cols-3 ${categories.length % 4 === 0 ? "lg:grid-cols-4" : categories.length >= 6 ? "lg:grid-cols-6" : "lg:grid-cols-5"}`}
      >
        {categories.map((tile) => {
          const active = tile.slug === hub?.slug;
          return (
            <Link
              key={tile.slug}
              href={hrefWith({ hub: active ? null : tile.slug })}
              aria-current={active ? "page" : undefined}
              className={`rounded-glam border p-4 transition duration-[180ms] ease-glam ${
                active
                  ? "border-accent-500 bg-accent-500 text-metal-ink"
                  : "border-line bg-surface text-ink hover:border-accent-500"
              }`}
            >
              <span aria-hidden className="text-2xl">{tile.emoji}</span>
              <span className="mt-2 block font-display text-[15px] font-bold leading-tight">{tile.name}</span>
              <span className={`mt-1 block text-xs ${active ? "text-metal-ink/80" : "text-ink-muted"}`}>
                {tile.blurb}
              </span>
            </Link>
          );
        })}
      </nav>

      <LocationFilter
        basePath={basePath}
        hub={hub?.slug ?? null}
        space={space?.slug ?? null}
        near={place ? (place.postcode ?? place.outcode) : nearText || null}
        radius={radiusMiles}
      />
      {nearText && !place ? (
        <p role="alert" className="-mt-5 text-sm text-warning">
          We couldn&rsquo;t find &ldquo;{nearText}&rdquo;. Check the postcode and try again.
        </p>
      ) : null}

      {/* --- Kind of space -------------------------------------------------- */}
      <nav aria-label="Where it happens" className="-mt-4 flex flex-wrap gap-2">
        {[{ slug: null, label: "Anywhere" }, ...WORKSPACE_FILTERS].map((option) => {
          const active = (space?.slug ?? null) === option.slug;
          return (
            <Link
              key={option.slug ?? "any"}
              href={hrefWith({ space: option.slug })}
              aria-current={active ? "page" : undefined}
              className={`tap-44 inline-flex min-h-9 items-center rounded-full border px-3.5 text-sm font-medium transition duration-[180ms] ease-glam ${
                active
                  ? "border-accent-500 bg-accent-500 text-metal-ink"
                  : "border-line bg-surface text-ink-muted hover:border-accent-500 hover:text-ink"
              }`}
            >
              {option.label}
            </Link>
          );
        })}
      </nav>

      <AdList ads={topAds} />

      {vendors.length === 0 ? (
        <EmptyState icon={<Storefront size={24} weight="light" />} title="Nobody here yet">
          {place
            ? `No vendors within ${radiusMiles} miles of ${place.postcode ?? place.outcode} yet.`
            : "No vendors here yet."}{" "}
          {space ? (
            <Link href={hrefWith({ space: null })} className="font-semibold text-accent-700">
              Show every kind of space
            </Link>
          ) : place && radiusMiles < 25 ? (
            <Link href={`${hrefWith({})}`.replace(`radius=${radiusMiles}`, "radius=25")} className="font-semibold text-accent-700">
              Search within 25 miles
            </Link>
          ) : hub ? (
            <Link href={hrefWith({ hub: null })} className="font-semibold text-accent-700">
              See every category
            </Link>
          ) : null}
          {city && !place && !hub && !space ? (
            <span className="mt-4 block">
              Vendors are joining {city} now.{" "}
              <Link href="/become-a-vendor" className="font-semibold text-accent-700">
                Are you a vendor here? Be one of the first
              </Link>
              {" · "}
              <Link href="/salons" className="font-semibold text-accent-700">
                See vendors across the UK
              </Link>
            </span>
          ) : null}
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
          <ul className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            {vendors.map((vendor, index) => (
              <Fragment key={vendor.id}>
              <li className="min-w-0">
                <Link
                  href={`/pro/${vendor.slug}?via=directory`}
                  className="group block overflow-hidden rounded-glam border border-line bg-surface shadow-card transition hover:border-accent-500"
                >
                  <div className="relative aspect-[4/3]">
                    <GlamImage
                      src={vendor.lookbook[0] ?? vendor.avatarUrl}
                      alt={`Work by ${vendor.name}`}
                      width={640}
                      height={480}
                      sizes="(max-width: 640px) 100vw, 33vw"
                      className="h-full w-full object-cover"
                    />
                    {vendor.sponsored ? (
                      <span className="absolute right-3 top-3 rounded-full bg-accent-500 px-2.5 py-1 text-xs font-bold text-metal-ink">
                        Sponsored
                      </span>
                    ) : vendor.isFeatured ? (
                      <span className="absolute right-3 top-3 rounded-full bg-accent-500 px-2.5 py-1 text-xs font-bold text-metal-ink">
                        Featured
                      </span>
                    ) : null}
                    {vendor.distanceKm !== null ? (
                      <span data-numeric className="absolute left-3 top-3 rounded-full bg-obsidian/85 px-2.5 py-1 text-xs font-semibold text-on-obsidian">
                        {formatMiles(vendor.distanceKm)}
                      </span>
                    ) : null}
                  </div>
                  <div className="p-4">
                    <p className="flex items-center gap-1.5 font-display text-lg font-bold text-ink">
                      {vendor.name}
                      <VerifiedBadge verified={vendor.isVerified} portfolioChecked={vendor.portfolioChecked} />
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-ink-muted">
                      <span className="flex items-center gap-1" data-numeric>
                        <Star size={13} weight="fill" className="text-accent-500" aria-hidden />
                        {vendor.rating.toFixed(1)}
                      </span>
                      <span className="flex items-center gap-1">
                        <MapPin size={13} aria-hidden />
                        {workspaceLabel(vendor.workspaceType)} · {vendor.sector}
                        {city ? "" : `, ${vendor.city}`}
                      </span>
                    </p>
                    <p className="mt-2 flex items-baseline justify-between text-sm">
                      <span className="truncate text-ink-muted">{vendor.hubs.join(" · ")}</span>
                      {vendor.fromMinor !== null ? (
                        <span data-numeric className="shrink-0 font-bold text-accent-700">
                          from {formatMoney(vendor.fromMinor)}
                        </span>
                      ) : null}
                    </p>
                  </div>
                </Link>
              </li>
              {inlineAfter(index).length > 0 ? (
                <li
                  className={`min-w-0 sm:col-span-2 ${
                    // One device-only ad: hide its cell too, not just the ad.
                    inlineAfter(index).length === 1 ? deviceClass(inlineAfter(index)[0].device) : ""
                  }`}
                >
                  <AdList ads={inlineAfter(index)} />
                </li>
              ) : null}
              </Fragment>
            ))}
          </ul>
          <div className="min-w-0 lg:sticky lg:top-24">
            <DirectoryMap
              near={place ? { lat: place.lat, lng: place.lng, label: place.postcode ?? place.outcode } : null}
              vendors={vendors.map((vendor) => ({
                id: vendor.id,
                slug: vendor.slug,
                name: vendor.name,
                sector: vendor.sector,
                area: vendor.area,
                isFeatured: vendor.isFeatured || vendor.sponsored,
                priceLabel: vendor.fromMinor !== null ? `from ${formatMoney(vendor.fromMinor)}` : "",
              }))}
            />
            <p className="mt-2 text-xs text-ink-muted">
              Pins show each vendor&rsquo;s area, not their address. You get the exact address once you book.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
