import type { Metadata } from "next";
import { cookies } from "next/headers";
import { DISCOVERY_COOKIE, storefrontSource } from "@/lib/server/booking-attribution";
import { StorefrontViewBeacon } from "./view-beacon";
import { VerifiedBadge } from "@/components/verified-badge";
import { currentFeeRates } from "@/lib/server/fee-config";
import { trustFeeFor } from "@/lib/domain/settlement";
import Link from "next/link";
import { citySlug } from "@/lib/domain/postcode";
import { notFound } from "next/navigation";
import {
  Clock,
  InstagramLogo,
  MapPin,
  ShieldCheck,
  Star,
  TiktokLogo,
} from "@phosphor-icons/react/dist/ssr";
import { getStorefront, storefrontDays, workspaceLabel } from "@/lib/server/storefront";
import { getSessionUser } from "@/lib/auth/session";
import { GlamImage } from "@/components/glam-image";
import { LookbookCarousel } from "./lookbook-carousel";
import { AreaMap } from "./area-map";
import { Card, EmptyState, SectionTitle } from "@/components/ui";
import { SectionNav, type SectionLink } from "@/components/section-nav";
import { describeDayHours } from "@/lib/domain/opening-hours";
import { vendorTags } from "@/lib/domain/vendor-tags";
import { aboutSections } from "@/lib/domain/about-sections";
import { SaveVendor } from "@/components/save-vendor";
import { prisma } from "@/lib/server/prisma";
import { formatDay } from "@/lib/format";
import { SITE_NAME, siteUrl } from "@/lib/site";
import { JsonLd, breadcrumbLd } from "@/components/json-ld";
import { StorefrontBooking } from "./storefront-booking";
import { AdList } from "@/components/ad-slot";
import { adsForSlot } from "@/lib/server/admin/marketing";
import { lookupOutcode } from "@/lib/server/geo";
import { TrackEvent } from "@/components/analytics";
import { CURRENCY, serviceItem } from "@/lib/analytics";

export const dynamic = "force-dynamic";

/** "Mon 28 Sep, 09:00", in UK time whatever the server's clock. */
const nextAvailableFormat = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Europe/London",
});

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const store = await getStorefront(slug);
  if (!store) return { title: "Storefront not found", robots: { index: false } };
  const services = [...new Set(store.menu.filter((item) => item.kind === "SERVICE").map((item) => item.name))].slice(0, 4);
  const title = `${store.name} — ${workspaceLabel(store.workspaceType)} in ${store.hub.city}`;
  const fallback = `Book ${store.name} in ${store.sector}, ${store.hub.city} on ${SITE_NAME}${
    services.length > 0 ? ` — ${services.join(", ")}` : ""
  }. See prices, photos, reviews and real availability, and pay only when the service is completed.`;
  const description = (store.bio ? `${store.bio.replace(/\s+/g, " ").trim()}` : fallback).slice(0, 300);
  return {
    title,
    description,
    alternates: { canonical: `${siteUrl()}/pro/${slug}` },
    openGraph: { type: "profile", title, description, url: `/pro/${slug}`, siteName: SITE_NAME, locale: "en_GB" },
    twitter: { card: "summary_large_image", title, description },
  };
}

/**
 * A vendor's storefront blade (Open Marketplace Directory §B):
 * glamnetapp.com/pro/:username.
 *
 * Lookbook, menu, calendar and reviews for one named vendor, and a booking
 * that goes to that vendor alone. The same page serves the vendor's own bio
 * link and a click-through from the directory. GLAMNET's listings add
 * `via=directory`; the proxy turns that into a cookie, and checkout reads the
 * cookie, never the browser's word, to tell the commission engine the two
 * apart (see booking-attribution.ts).
 */
export default async function StorefrontPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<{ via?: string; book?: string; day?: string; where?: string; time?: string }>;
}) {
  const [{ slug }, { via, book, day, where, time }, cookieStore] = await Promise.all([
    params,
    searchParams,
    cookies(),
  ]);
  // What checkout will decide: the marker on this request (the proxy has just
  // recorded it; one followed from another website never gets this far, the
  // proxy redirects it without the marker) or a discovery recorded earlier.
  const source =
    via === "directory" ? "MARKETPLACE" : storefrontSource(cookieStore.get(DISCOVERY_COOKIE)?.value, slug);
  // A basket carried through sign-in (see StorefrontBooking's `resume`).
  // Unknown ids are dropped against the menu there; the day must look like one.
  const resume = book
    ? {
        serviceIds: book.split(",").filter(Boolean).slice(0, 20),
        date: day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null,
        location: where ?? null,
        // A time picked on the search results; only ever a suggestion — the
        // sheet selects it only if it is among the slots still free.
        time: time && !Number.isNaN(Date.parse(time)) ? new Date(time).toISOString() : null,
      }
    : null;
  const store = await getStorefront(slug);
  if (!store) notFound();

  // "Next available" is for the shortest service on the menu: whether this
  // vendor can fit the customer in at all, before they choose anything.
  const shortest = Math.min(
    ...store.menu.filter((item) => item.kind === "SERVICE").map((item) => item.durationMinutes),
  );

  // Everything else the page needs depends only on the store, so it is asked
  // for in one round rather than one lookup after another.
  const viewerPromise = getSessionUser();
  const [viewer, ownArea, feeRates, nextFree, saved, topAds, footerAds] = await Promise.all([
    viewerPromise,
    // The public pin: the centre of the vendor's own outward code.
    store.sector !== store.hub.sector ? lookupOutcode(store.sector) : null,
    currentFeeRates(),
    store.isAcceptingWork && Number.isFinite(shortest)
      ? storefrontDays(store.id, shortest, new Date()).then(
          (days) => days.find((day) => day.firstStartAt)?.firstStartAt ?? null,
        )
      : null,
    // Whether this customer has already saved the vendor. Only asked for a
    // signed-in customer — nobody else can save, so nobody else needs the query.
    viewerPromise.then(async (viewer) =>
      viewer?.role === "CUSTOMER" && viewer.customerId
        ? (await prisma.savedVendor.count({
            where: { customerId: viewer.customerId, providerId: store.id },
          })) > 0
        : false,
    ),
    adsForSlot("STOREFRONT_TOP", { city: store.hub.city }),
    adsForSlot("STOREFRONT_FOOTER", { city: store.hub.city }),
  ]);

  const area = ownArea
    ? { lat: ownArea.lat, lng: ownArea.lng }
    : store.hub.latitude !== null && store.hub.longitude !== null
      ? { lat: store.hub.latitude, lng: store.hub.longitude }
      : null;
  // Before the first review there is no score to show: the stored rating is
  // only the default, and "5.0 · no reviews yet" reads as a mistake.
  //
  // Averaged over the loaded page of reviews; the count beside it is the true
  // total, which is the figure a customer is actually judging the score by.
  const reviewAverage =
    store.reviews.length > 0
      ? store.reviews.reduce((sum, review) => sum + review.rating, 0) / store.reviews.length
      : null;
  const backHref = `/${citySlug(store.hub.city)}/salons`;

  // The guided About, skipping whatever the vendor left blank.
  const about = aboutSections(store);

  const tags = vendorTags({
    workspaceType: store.workspaceType,
    travelsToClients: store.travelsToClients,
    amenities: store.amenities,
  });

  // A long storefront is a lot of thumb on a phone. Only list a section the
  // page actually has: a Reviews link that jumps to an empty box is worse
  // than no link at all.
  const sections: SectionLink[] = [
    ...(store.lookbook.length > 0 ? [{ id: "photos", label: "Photos" }] : []),
    { id: "services", label: "Services" },
    ...(area ? [{ id: "where", label: "Where" }] : []),
    ...(store.reviews.length > 0 ? [{ id: "reviews", label: "Reviews" }] : []),
    { id: "about", label: "About" },
  ];

  // Structured data: the vendor as a local beauty business, with its menu,
  // hours and rating, so search and AI assistants can answer "who does
  // knotless braids in Leeds" with this page.
  const pageUrl = `${siteUrl()}/pro/${slug}`;
  const priced = store.menu.filter((item) => item.kind === "SERVICE");
  const prices = priced.map((item) => item.priceMinor / 100);
  const pad = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  const businessLd = {
    "@context": "https://schema.org",
    "@type": "BeautySalon",
    "@id": `${pageUrl}#business`,
    name: store.name,
    url: pageUrl,
    description: store.bio || undefined,
    ...(store.lookbook[0]?.url || store.avatarUrl ? { image: [store.lookbook[0]?.url, store.avatarUrl].filter(Boolean) } : {}),
    address: {
      "@type": "PostalAddress",
      postalCode: store.sector,
      addressLocality: store.hub.city,
      addressCountry: "GB",
    },
    ...(area ? { geo: { "@type": "GeoCoordinates", latitude: area.lat, longitude: area.lng } } : {}),
    areaServed: store.hub.city,
    ...(prices.length > 0
      ? { priceRange: `£${Math.min(...prices).toFixed(0)}–£${Math.max(...prices).toFixed(0)}`, currenciesAccepted: "GBP" }
      : {}),
    ...(reviewAverage !== null
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Number(reviewAverage.toFixed(1)),
            reviewCount: store.reviewCount,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
    openingHoursSpecification: store.weekHours.flatMap((day) =>
      day.windows.map((window) => ({
        "@type": "OpeningHoursSpecification",
        dayOfWeek: `https://schema.org/${day.name}`,
        opens: pad(window.startMinute),
        closes: pad(window.endMinute),
      })),
    ),
    sameAs: [
      store.instagramHandle ? `https://www.instagram.com/${store.instagramHandle.replace(/^@/, "")}` : null,
      store.tiktokHandle ? `https://www.tiktok.com/@${store.tiktokHandle.replace(/^@/, "")}` : null,
    ].filter(Boolean),
    ...(priced.length > 0
      ? {
          hasOfferCatalog: {
            "@type": "OfferCatalog",
            name: `${store.name} services`,
            itemListElement: priced.slice(0, 30).map((item) => ({
              "@type": "Offer",
              price: (item.priceMinor / 100).toFixed(2),
              priceCurrency: "GBP",
              itemOffered: {
                "@type": "Service",
                name: item.name,
                description: item.description || undefined,
                category: item.category,
              },
            })),
          },
        }
      : {}),
  };

  return (
    <div data-page-width="wide" className="space-y-8 pb-6">
      <JsonLd data={businessLd} />
      <JsonLd
        data={breadcrumbLd([
          { name: "Home", path: "/" },
          { name: `Salons in ${store.hub.city}`, path: backHref },
          { name: store.name, path: `/pro/${slug}` },
        ])}
      />
      <StorefrontViewBeacon slug={slug} viaDirectory={via === "directory"} />
      {/* --- Lookbook carousel: the three best transformations ------------
          Only rendered once the vendor has uploaded looks: three empty
          frames would be the loudest thing on the page and say nothing. */}
      {store.lookbook.length > 0 ? (
        <div id="photos" data-section-target>
        <LookbookCarousel
          looks={store.lookbook.map((image) => ({ id: image.id, url: image.url, caption: image.caption }))}
          providerName={store.name}
          backHref={backHref}
        />
        </div>
      ) : null}

      {/* --- Identity ------------------------------------------------------ */}
      <section>
        <div className="flex items-center gap-4">
          {store.avatarUrl ? (
            <GlamImage
              src={store.avatarUrl}
              alt={store.name}
              width={160}
              height={160}
              className="h-16 w-16 shrink-0 rounded-full object-cover ring-1 ring-line sm:h-24 sm:w-24"
            />
          ) : null}
          <h1 className="flex items-center gap-2 font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">
            {store.name}
            <VerifiedBadge verified={store.isVerified} portfolioChecked={store.portfolioCheckedAt !== null} size={24} />
          </h1>
        </div>
        <p className="mt-3 flex items-center gap-1 text-[15px] text-ink-muted">
          <MapPin size={14} weight="light" aria-hidden />
          {workspaceLabel(store.workspaceType)} · {store.sector}, {store.hub.city}
          {store.workspaceType !== "MOBILE" && store.travelsToClients ? " · Also travels to you" : ""}
        </p>
        {store.isVerified || store.portfolioCheckedAt !== null ? null : (
          <p className="mt-2 max-w-xl text-xs text-ink-muted">
            {store.name} is new to GLAMNET and still building their profile. Every vendor runs their own
            independent business; your card is only held, and paid when you give them your PIN once the service is completed.
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {reviewAverage === null ? (
            <span className="inline-flex min-h-11 items-center rounded-full bg-cta px-4 text-sm font-bold text-on-cta">
              New on Glamnet
            </span>
          ) : (
            <span className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-sunken px-4 text-sm text-ink-muted" data-numeric>
              <Star size={16} weight="fill" className="text-accent-500" aria-hidden />
              <span className="font-bold text-ink">{reviewAverage.toFixed(1)}</span>(
              {store.reviewCount} {store.reviewCount === 1 ? "review" : "reviews"})
            </span>
          )}
          <SaveVendor
            providerId={store.id}
            initialSaved={saved}
            canSave={viewer?.role === "CUSTOMER" && Boolean(viewer.customerId)}
            signInHref={`/sign-in?next=${encodeURIComponent(`/pro/${slug}`)}`}
          />

          {store.instagramHandle ? (
            <a
              href={`https://instagram.com/${store.instagramHandle}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`Instagram, @${store.instagramHandle}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink hover:border-ink"
            >
              <InstagramLogo size={16} aria-hidden />
              Instagram
            </a>
          ) : null}
          {store.tiktokHandle ? (
            <a
              href={`https://tiktok.com/@${store.tiktokHandle}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`TikTok, @${store.tiktokHandle}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-sm font-semibold text-ink hover:border-ink"
            >
              <TiktokLogo size={16} aria-hidden />
              TikTok
            </a>
          ) : null}
        </div>
        {tags.length > 0 ? (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <li
                key={tag.label}
                className="inline-flex min-h-8 items-center rounded-full bg-sunken px-3 text-xs font-semibold text-ink-muted"
              >
                {tag.label}
              </li>
            ))}
          </ul>
        ) : null}

        {store.bio ? <p className="mt-4 max-w-2xl text-[15px] text-ink-muted">{store.bio}</p> : null}
        <p className="mt-5 flex min-h-14 items-center gap-3 rounded-glam bg-cta px-4 py-3 text-[15px] text-on-cta sm:px-5">
          <Clock size={22} weight="bold" className="shrink-0" aria-hidden />
          {nextFree ? (
            <span>
              <span className="font-bold">Next available:</span> {nextAvailableFormat.format(new Date(nextFree))}
            </span>
          ) : (
            <span>No free times in the next two weeks.</span>
          )}
        </p>
      </section>

      <AdList ads={topAds} />

      <SectionNav sections={sections} />

      {/* --- Menu, calendar and checkout ---------------------------------- */}
      <TrackEvent
        name="view_item"
        dedupeKey={store.id}
        params={{
          currency: CURRENCY,
          vendor_id: store.id,
          booking_source: source === "MARKETPLACE" ? "marketplace" : "direct_link",
          items: store.menu
            .filter((item) => item.kind === "SERVICE")
            .slice(0, 25)
            .map((item, index) => ({
              ...serviceItem({ ...item, vendor: store.name, city: store.hub.city }),
              index,
            })),
        }}
      />

      <div id="services" data-section-target>
      {store.isAcceptingWork ? (
      <StorefrontBooking
        slug={slug}
        providerName={store.name}
        menu={store.menu}
        source={source}
        hasWorkspace={store.workspaceType !== "MOBILE"}
        workspaceLabel={`${workspaceLabel(store.workspaceType)} in ${store.sector}`}
        travelsToClients={store.travelsToClients}
        travelFeeMinor={store.hub.travelFeeMinor}
        trustFeeMinor={trustFeeFor(feeRates)}
        lateCancellationFeeBps={feeRates.lateCancellationFeeBps}
        noShowFeeBps={feeRates.noShowFeeBps}
        nearbyNails={store.nearbyNails}
        signedInAsCustomer={viewer?.role === "CUSTOMER"}
        vendorArea={area}
        resume={resume}
      />
      ) : (
        // Paused, not gone: the page stays up for the vendor's bio link, but
        // nothing here can be booked until they switch bookings back on.
        <Card className="p-5">
          <p className="font-display text-lg font-bold text-ink">
            {store.name} isn&rsquo;t taking new bookings right now
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            Save them to come back later, or find someone else nearby.
          </p>
          <Link
            href={`/${citySlug(store.hub.city)}/salons`}
            className="mt-3 inline-flex text-sm font-semibold text-ink underline underline-offset-4"
          >
            See vendors in {store.hub.city}
          </Link>
        </Card>
      )}
      </div>

      {/* --- Where: the area only, never the address ---------------------- */}
      {area ? (
        <section id="where" data-section-target>
          <SectionTitle hint="Area shown, not the address">Where</SectionTitle>
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_18rem] md:items-start">
            <AreaMap center={area} label={`${store.name}'s area`} />
            <p className="text-sm text-ink-muted">
              {store.workspaceType === "MOBILE"
                ? `${store.name} travels to clients from ${store.sector}, ${store.hub.city}.`
                : `${workspaceLabel(store.workspaceType)} in ${store.sector}, ${store.hub.city}${store.travelsToClients ? ", and travels to clients too" : ""}.`}{" "}
              The exact address is shared once your booking is confirmed.
            </p>
          </div>
        </section>
      ) : null}

      {/* --- Client review matrix: read-only ------------------------------ */}
      <section id="reviews" data-section-target>
        <SectionTitle
          hint={
            store.reviewCount > store.reviews.length
              ? `${store.reviewCount} in total · most recent first`
              : "Left by clients after their appointment"
          }
        >
          Reviews
        </SectionTitle>
        {store.reviews.length === 0 ? (
          <EmptyState icon={<Star size={24} weight="light" />}>
            No reviews yet. Reviews appear once a client has finished an appointment.
          </EmptyState>
        ) : (
          <ul className="grid gap-2 md:grid-cols-2">
            {store.reviews.map((review) => (
              <li key={review.id}>
                <Card className="h-full p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="flex gap-0.5" aria-label={`${review.rating} out of 5`}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star
                          key={star}
                          size={13}
                          weight={star <= review.rating ? "fill" : "light"}
                          className={star <= review.rating ? "text-accent-500" : "text-ink-muted/50"}
                          aria-hidden
                        />
                      ))}
                    </span>
                    <span className="text-xs text-ink-muted">
                      {review.services.join(" + ")} · {formatDay(review.at)}
                    </span>
                  </div>
                  {review.note ? <p className="mt-2 text-[15px] text-ink">{review.note}</p> : null}
                  {review.reply ? (
                    <div className="mt-3 rounded-glam-sm border-l-2 border-ink bg-sunken p-3">
                      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                        Reply from {store.name}
                      </p>
                      <p className="mt-1 whitespace-pre-line text-sm text-ink">{review.reply}</p>
                    </div>
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* --- About: hours and the practical questions -------------------- */}
      <section id="about" data-section-target>
        <SectionTitle
          hint={store.openUntilLabel ?? undefined}
        >
          About {store.name}
        </SectionTitle>

        {about.length > 0 ? (
          <div className="mb-4 grid gap-4 sm:grid-cols-3">
            {about.map((section) => (
              <div key={section.key}>
                <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                  {section.heading}
                </h3>
                {/* whitespace-pre-line so a vendor's own line breaks survive;
                    the field is a textarea, and they use them. */}
                <p className="mt-1.5 whitespace-pre-line text-[15px] text-ink-muted">
                  {section.body}
                </p>
              </div>
            ))}
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Card className="p-4">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
              Opening hours
            </h3>
            {/* Straight from the ProviderAvailability rows the vendor edits in
                their dashboard, so a storefront cannot say "closed today"
                while the dashboard says "working". */}
            <dl className="mt-2 space-y-1">
              {store.weekHours.map((day) => (
                <div key={day.dayOfWeek} className="flex justify-between gap-3">
                  <dt className="text-sm text-ink-muted">{day.name}</dt>
                  <dd
                    data-numeric
                    className={`text-sm ${
                      day.windows.length === 0
                        ? "text-ink-muted/70"
                        : "font-medium text-ink"
                    }`}
                  >
                    {describeDayHours(day)}
                  </dd>
                </div>
              ))}
            </dl>
            {/* Being at work is not the same as being free, so the hours never
                speak to bookability — "Next available" above does. */}
            <p className="mt-3 text-xs text-ink-muted">
              Working hours, not free slots. Check availability when you book.
            </p>
          </Card>

          <Card className="p-4">
            <h3 className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
              Good to know
            </h3>
            <ul className="mt-2 space-y-2">
              {/* Facts about how Glamnet works, plus the two that come from
                  this vendor's own record. Nothing that needs a field they
                  have not filled in. */}
              <TrustPoint>
                {store.isVerified
                  ? "Verified badge: insurance, licence or certificate checked by GLAMNET"
                  : store.portfolioCheckedAt !== null
                    ? "Portfolio checked: real photos of their own work, a linked social account, and ID and bank checked by Stripe"
                    : "New to GLAMNET: see their photos and reviews, and pay only once the service is completed"}
              </TrustPoint>
              <TrustPoint>
                {store.workspaceType === "MOBILE"
                  ? `Travels to clients across ${store.sector}`
                  : `${workspaceLabel(store.workspaceType)} in ${store.sector}${
                      store.travelsToClients ? ", and travels to you" : ""
                    }`}
              </TrustPoint>
              <TrustPoint>
                Price confirmed before you pay — no surprises on the day
              </TrustPoint>
              <TrustPoint>
                Card held at booking, taken with your PIN at the end
              </TrustPoint>
            </ul>
          </Card>
        </div>
      </section>

      <AdList ads={footerAds} />

      <p className="text-center">
        <Link
          href={backHref}
          className="inline-flex min-h-12 items-center rounded-full border border-line bg-surface px-5 text-sm font-semibold text-ink hover:border-ink"
        >
          ← More vendors in {store.hub.city}
        </Link>
      </p>
    </div>
  );
}

function TrustPoint({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2 text-sm text-ink-muted">
      <ShieldCheck
        size={15}
        weight="light"
        aria-hidden
        className="mt-0.5 shrink-0 text-ink"
      />
      <span>{children}</span>
    </li>
  );
}
