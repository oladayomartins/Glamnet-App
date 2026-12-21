import type { Metadata } from "next";
import Link from "next/link";
import { percent } from "@/lib/domain/fee-rates";
import { citySlug } from "@/lib/domain/postcode";
import { getSessionUser } from "@/lib/auth/session";
import { AdList } from "@/components/ad-slot";
import { CampaignNotice } from "@/components/campaign-banner";
import { adsForSlot, liveBanners } from "@/lib/server/admin/marketing";
import type { ReactNode } from "react";
import {
  ArrowRight,
  CalendarCheck,
  Hand,
  Heart,
  MagnifyingGlass,
  PaintBrush,
  Receipt,
  Lightning,
  LockKey,
  SealCheck,
  Scissors,
  ShieldCheck,
  SquaresFour,
} from "@phosphor-icons/react/dist/ssr";
import { getPricingContext } from "@/lib/server/emergency-config";
import { getCachedMarketingData } from "@/lib/server/marketing";
import { BlockHeading } from "@/components/ui";
import { BookingLauncher } from "@/components/booking-launcher";
import { FeaturedProviders } from "@/components/featured-providers";
import { ProviderCard } from "@/components/provider-card";
import { promotedProviderIds } from "@/lib/server/promotions";
import { rotate } from "@/lib/domain/promotions";
import { DiscoveryRail } from "@/components/discovery-rail";
import { cachedDiscoveryVendors } from "@/lib/server/discovery";
import { qualifyingRows } from "@/lib/domain/discovery-rows";
import { GlamImage } from "@/components/glam-image";
import { BrandImage } from "@/components/brand-image";
import { Rail } from "@/components/rail";
import {
  GOOGLE_REVIEW_BADGE_PATH,
  GOOGLE_REVIEW_URL,
  HERO_IMAGE_PATH,
  categoryImagePath,
  HOW_IT_WORKS_IMAGE_PATHS,
  brandMediaOrigin,
} from "@/lib/imagekit";
import type { ProviderCardData } from "@/components/provider-card";
import { BlogCard } from "@/components/blog-card";
import { JsonLd, faqLd } from "@/components/json-ld";
import { listPostCards } from "@/lib/server/blog";
import { SITE_TAGLINE } from "@/lib/site";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

/**
 * Category icons. Phosphor, Light weight — the whole icon set is one stroke
 * width, so a category we have not drawn for falls back to the generic tile
 * icon rather than borrowing a heavier mark from somewhere else.
 */
const CATEGORY_ICONS: Record<string, ReactNode> = {
  "Afro & Textured": <Scissors size={18} weight="light" />,
  "MUA Glam & Asian Bridal": <PaintBrush size={18} weight="light" />,
  "Manicures & Pedicures": <Hand size={18} weight="light" />,
  "Massage & Wellness": <Heart size={18} weight="light" />,
};

/** §C-01 block 5. Three steps, in the customer's order, one line each. */
const HOW_IT_WORKS = [
  {
    icon: <MagnifyingGlass size={20} weight="light" />,
    title: "Find your vendor",
    body: "Search by service and postcode, then compare verified vendors nearest first — their work, prices and reviews.",
  },
  {
    icon: <CalendarCheck size={20} weight="light" />,
    title: "Book a real slot",
    body: "Pick your services and a time from their live calendar. You see the full price upfront, and your card is only held.",
  },
  {
    icon: <LockKey size={20} weight="light" />,
    title: "Pay with your PIN",
    body: "Happy with the result? Give your vendor your 4-digit PIN to release the payment. Not happy? Keep the PIN and tell us — the money stays on hold.",
  },
];

/**
 * Below this many, a count reads as "nobody is here" rather than as proof, so
 * the page says what is true of every vendor instead. The numbers are never
 * rounded up or invented — they are left out until they help.
 */
const SHOW_COUNTS_FROM = 10;

function prosLabel(count: number): string | null {
  return count >= SHOW_COUNTS_FROM ? `${count} vendors` : null;
}

/** The platform's own promises — shown where a marketplace would put reviews. */
const PROMISES = [
  {
    icon: <SealCheck size={22} weight="fill" />,
    title: "Real work, checked",
    body: "Portfolio checked vendors show at least 4 photos of their own work, a linked Instagram or TikTok, and ID checked through Stripe. The Verified badge means we've also seen their insurance, licence or certificate.",
  },
  {
    icon: <Receipt size={22} weight="light" />,
    title: "One honest price",
    body: "Every line itemised before you book — services, any travel, any short-notice rate.",
  },
  {
    icon: <LockKey size={22} weight="fill" />,
    title: "PIN paid when service is completed",
    body: "Your card is held, not charged, until you give your vendor the PIN. Not right? Keep it, and report the problem with photos.",
  },
];

/**
 * Plain answers to the questions people ask about GLAMNET — on the page and
 * as FAQPage markup, which is what search snippets and AI assistants quote.
 * Kept to what is true of every booking, with no figures that can change.
 */
function homeFaqs(cities: string[]): { question: string; answer: string }[] {
  return [
    {
      question: "What is GLAMNET?",
      answer:
        "GLAMNET is the UK's marketplace for the Black and Asian beauty, wellness and celebrations community. You can find and book verified independent vendors who specialise in Afro and textured hair, braids, twists, fades, silk presses, wig installs, Asian bridal makeup, gele, BIAB and nails, massage, and event photography and decor — at their home salon, private room or chair, or at your door.",
    },
    {
      question: "How do I find a Black hairdresser or braider near me?",
      answer:
        "Search for the service you want and enter your postcode. GLAMNET shows vendors nearest first, with their work, prices, reviews and real availability, so you can book a time they can genuinely make.",
    },
    {
      question: "When do I pay for a GLAMNET booking?",
      answer:
        "You see the full, itemised price before you book and your card is only held, not charged. When the appointment is finished and you're happy, you give your vendor your 4-digit PIN, which releases the payment. If something is wrong, keep the PIN and tell us — the money stays on hold.",
    },
    {
      question: "Can I book a hair or makeup appointment at short notice?",
      answer:
        "Yes. Search shows each vendor's first genuinely free time, so you can pick someone free today and book them directly. A short-notice surcharge applies inside the emergency window and is shown upfront before you confirm.",
    },
    {
      question: "Are GLAMNET vendors verified?",
      answer:
        "GLAMNET vets vendors by their real work, not paperwork. Portfolio checked vendors show at least 4 photos of their own work, a linked Instagram or TikTok, and have completed ID and bank checks through Stripe. Vendors with the optional Verified badge have also had their insurance, licence or certificate checked by GLAMNET, and vendors offering licensed treatments such as massage, lash extensions and cluster lashes, chemical relaxers and acrylic or BIAB nails are encouraged to show their insurance. Look for the Verified badge if that matters to you. Each vendor runs their own independent business.",
    },
    {
      question: "Which cities does GLAMNET cover?",
      answer:
        cities.length > 0
          ? `GLAMNET works across the UK, with vendors in ${cities.slice(0, 8).join(", ")}${cities.length > 8 ? " and more" : ""}. Search by postcode to see who covers your area.`
          : "GLAMNET works across the UK. Search by postcode to see which vendors cover your area.",
    },
  ];
}

/** The contained column every block below the hero sits in. */
function Container({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`mx-auto w-full max-w-[var(--glam-page-max)] px-4 ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * The customer home is a marketplace, not a dashboard.
 *
 * Five blocks in a fixed order — search hero, categories, featured vendors,
 * cities, how it works — and then the CTA band. Each block gets at most one
 * metal element, which is why the hero's submit, the active filter chip and
 * the CTA's primary button are the only metal on the page.
 *
 * The browse blocks are rails rather than wrapping grids: they are a glance,
 * not a search, and the point is to show there is more without spending four
 * rows of the page saying so. Search is where everything is, and that stays a
 * grid.
 */
export default async function MarketingPage() {
  // One round of lookups, all at once. These used to run in three waves —
  // the page data, then the paid spotlight, then the discovery rows, then
  // (once the page had rendered) the banner and each ad slot — so a visit
  // waited for the sum of them rather than the slowest.
  const [
    { providers, categories, cities, searchHints, stats },
    { thresholdMinutes, feeRates },
    spotlightIds,
    discovery,
    [campaign],
    bannerAds,
    middleAds,
    bottomAds,
    guides,
  ] = await Promise.all([
    getCachedMarketingData(),
    getPricingContext(),
    promotedProviderIds("HOME_SPOTLIGHT"),
    cachedDiscoveryVendors(),
    getSessionUser().then((viewer) => liveBanners(viewer?.role ?? null)),
    adsForSlot("HOME_BANNER"),
    adsForSlot("HOME_MIDDLE"),
    adsForSlot("HOME_BOTTOM"),
    listPostCards({ take: 3 }).catch(() => []),
  ]);
  const faqs = homeFaqs(cities.filter((city) => city.providerCount > 0).map((city) => city.label));

  // Discovery rows. Each is dropped rather than padded when its query comes
  // back short — see lib/domain/discovery-rows.ts for why a thin "Trending"
  // rail is the same mistake as a made-up booking counter.
  const rows = qualifyingRows(discovery);

  // Quick picks in the search bar: only areas where someone can be booked.
  const areas = cities
    .filter((city) => city.providerCount > 0 && city.hubId)
    .map((city) => ({
      hubId: city.hubId!,
      name: city.label,
      city: city.label,
      sector: city.sector,
    }));

  // Every booking is made with one chosen vendor on their storefront, so a
  // vendor without a storefront yet has nowhere to send a customer.
  const cards: ProviderCardData[] = providers.flatMap((provider) => provider.storefrontSlug ? [{
    id: provider.id,
    name: provider.name,
    href: `/pro/${provider.storefrontSlug}?via=directory`,
    rating: provider.rating,
    reviewCount: provider.reviewCount,
    completedBookings: provider.completedBookings,
    city: provider.city,
    sector: provider.sector,
    fromMinor: provider.fromMinor,
    travelFeeMinor: provider.travelFeeMinor,
    vetted: provider.vetted,
    portfolioChecked: provider.portfolioChecked,
    imageUrl: provider.avatarUrl,
    freeTonight: provider.freeTonight,
    specialities: provider.specialities,
  }] : []);

  // Paid home-page spotlight. Its own row, apart from "Featured vendors", which
  // promises it is never ranked by payment. Fresh order on every visit so
  // everyone who bought it gets turns at the front.
  const spotlight = rotate(
    cards.filter((card) => spotlightIds.has(card.id)),
    cards.length,
  );

  return (
    // `full` hands the whole width to the page, which then contains its own
    // sections — so the hero can run edge to edge without a child trying to
    // break out of a container it sits inside.
    <div data-page-width="full" className="-mt-6 pb-6">
      {/* ================= Block 1 — search hero ====================== */}
      {/*
        Two columns on a plain canvas: the promise and the search on the left,
        the photograph in its own rounded frame on the right. The copy no
        longer sits over the picture, so its contrast never depends on how far
        a crop happens to zoom — and the band reads the same in both themes.

        Below `lg` the photograph follows the search rather than leading it,
        so the search bar stays on the first screen of a phone.
      */}
      <section className="relative">
        <Container className="grid items-center gap-10 pb-12 pt-8 sm:pt-12 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:gap-14 lg:pb-16 lg:pt-14">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 rounded-full bg-sunken px-3 py-1.5 text-xs font-semibold text-ink">
              {/* Jade means live. One breathing dot, and the words carry the
                  meaning on their own if the motion is switched off. */}
              <span
                aria-hidden
                className="breathe h-2 w-2 shrink-0 rounded-full bg-normal"
              />
              {SITE_TAGLINE}
            </p>

            <h1 className="mt-5 font-display text-[2.75rem] font-extrabold leading-[1] tracking-[-0.035em] text-ink sm:text-[3.75rem] lg:text-[4.25rem] xl:text-[4.75rem]">
              Beauty vendors who know your hair, your skin, your culture
            </h1>

            {/* Two lengths. On a phone the full paragraph pushes the search
                bar off the first screen, so phones get the specialisms only;
                the promises it drops are on the page further down. */}
            <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-ink-muted sm:hidden">
              Braids, fades, Asian bridal, gele, BIAB, massage, event
              photography and decor, from verified independent vendors.
            </p>
            <p className="mt-6 hidden max-w-xl text-lg leading-relaxed text-ink-muted sm:block">
              Braids, twists, fades, Asian bridal, gele, BIAB, massage, plus
              event photography and decor from verified independent vendors who
              specialise in Black and Asian beauty and celebrations — at their
              home salon, studio or chair, or at your door.
            </p>

            <div className="mt-8">
              <BookingLauncher
                areas={areas}
                hints={searchHints}
                thresholdMinutes={thresholdMinutes}
              />
            </div>

            <Link
              href="/salons"
              className="tap-44 mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-ink underline decoration-ink/30 underline-offset-4 transition hover:decoration-ink"
            >
              Or browse every salon, chair and studio near you
              <ArrowRight size={14} weight="bold" aria-hidden />
            </Link>

            {/* Trust figures. Real counts, never rounded up. */}
            <dl className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line pt-6">
              <HeroFigure
                icon={<ShieldCheck size={14} weight="fill" aria-hidden />}
                value={
                  stats.verifiedCount >= SHOW_COUNTS_FROM
                    ? String(stats.verifiedCount)
                    : "Verified"
                }
                label={
                  stats.verifiedCount >= SHOW_COUNTS_FROM
                    ? "Verified vendors"
                    : "Verified Badge = checked by us"
                }
              />
              <HeroFigure
                icon={<LockKey size={14} weight="fill" aria-hidden />}
                value="PIN"
                label="Paid when service is completed"
              />
              <HeroFigure
                icon={<Lightning size={14} weight="fill" aria-hidden />}
                value="Same-day"
                label="Short-notice bookings"
              />

              {/*
                On the same row as the figures, and last in it. Those are
                counts; this is an invitation, so it reads better after the
                statements than among them — and it only appears once there is
                a review form to send people to.
              */}
              {GOOGLE_REVIEW_URL ? (
                <a
                  href={GOOGLE_REVIEW_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="tap-44 inline-flex items-center transition duration-[180ms] ease-glam hover:opacity-85"
                >
                  <BrandImage
                    path={GOOGLE_REVIEW_BADGE_PATH}
                    alt="Leave us a review on Google"
                    width={813}
                    height={260}
                    sizes="160px"
                    className="h-10 w-auto"
                  />
                </a>
              ) : null}
            </dl>
          </div>

          {/*
            The photograph, in a frame of its own. The source is a wide 8:3
            with the subject on the right, so the crop is anchored there; a
            portrait frame on desktop, a landscape one on a phone.
          */}
          <div className="relative min-w-0">
            <div className="relative overflow-hidden rounded-[28px] bg-sunken">
              <BrandImage
                path={HERO_IMAGE_PATH}
                alt="A client with fresh braids and evening makeup at home"
                width={1600}
                height={600}
                sizes="(max-width: 1023px) 100vw, 50vw"
                className="aspect-[4/3] w-full object-cover object-[74%_center] sm:aspect-[16/10] lg:aspect-[4/5] xl:aspect-[5/6]"
              />
            </div>
          </div>
        </Container>
      </section>

      {/* ================= Announcements and sponsored slot ============= */}
      <Container className="space-y-4 pt-8 empty:hidden">
        <CampaignNotice campaign={campaign ?? null} />
        <AdList ads={bannerAds} />
      </Container>

      {/* ================= Block 2 — service categories ================ */}
      {categories.length > 0 ? (
        <Container className="pt-16 sm:pt-24">
          <BlockHeading
            title="Browse by specialty"
            lede="Specialists in Black and Asian hair, makeup, nails and wellness."
            action={<SeeAll href="/salons" />}
          />

          <Rail label="Service categories">
            {categories.map((category) => (
              <Link
                key={category.name}
                // Every tile is an admin-managed category, so it opens the
                // directory filtered to it.
                href={`/salons?hub=${category.slug}`}
                className="group w-[180px] shrink-0 snap-start sm:w-[210px]"
              >
                <span className="relative block overflow-hidden rounded-glam">
                  {/* Anything really uploaded against the service wins; the
                      shipped artwork is the fallback, and a category with
                      neither still falls through to the brand metal. */}
                  {category.imageUrl ? (
                    <GlamImage
                      src={category.imageUrl}
                      alt=""
                      width={420}
                      height={320}
                      sizes="210px"
                      className="aspect-[4/3] w-full object-cover transition duration-[320ms] ease-glam group-hover:scale-[1.03]"
                    />
                  ) : categoryImagePath(category.name) ? (
                    <BrandImage
                      path={categoryImagePath(category.name)!}
                      alt=""
                      width={420}
                      height={320}
                      sizes="210px"
                      className="aspect-[4/3] w-full object-cover transition duration-[320ms] ease-glam group-hover:scale-[1.03]"
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="block aspect-[4/3] w-full bg-placeholder"
                    />
                  )}
                  {/* The icon survives the photograph rather than being
                      replaced by it, on a surface chip so it stays legible
                      whatever the image behind it is doing. */}
                  <span
                    aria-hidden
                    className="absolute left-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-full bg-surface/90 text-brand-700 backdrop-blur"
                  >
                    {CATEGORY_ICONS[category.name] ?? (
                      <SquaresFour size={18} weight="light" />
                    )}
                  </span>
                </span>

                {/* Label beneath the image rather than over it: a category
                    name on a photograph of a face is the one place contrast
                    cannot be guaranteed. */}
                <span className="mt-2.5 block text-sm font-semibold text-ink">
                  {category.name}
                </span>
                <span className="mt-0.5 block text-xs text-ink-muted">
                  {prosLabel(category.providerCount) ?? "View vendors"}
                </span>
              </Link>
            ))}

            {/* The last card is the way out of the rail, in the rose tint. */}
            <Link
              href="/salons"
              className="w-[180px] shrink-0 snap-start sm:w-[210px]"
            >
              <span className="flex aspect-[4/3] w-full items-center justify-center rounded-glam border border-brand-200 bg-brand-50 text-brand-700 transition duration-[180ms] ease-glam hover:bg-brand-100">
                <SquaresFour size={28} weight="light" aria-hidden />
              </span>
              <span className="mt-2.5 block text-sm font-semibold text-brand-700">
                All vendors
              </span>
              <span className="mt-0.5 block text-xs text-ink-muted">
                Every specialty
              </span>
            </Link>
          </Rail>
        </Container>
      ) : null}

      {/* ================= Block 3 — featured vendors ================ */}
      {cards.length > 0 ? (
        <Container className="pt-16 sm:pt-24">
          <BlockHeading
            title="Featured vendors"
            lede="Ranked by rating and completed work, never by what they paid us."
            action={<SeeAll href="/salons" />}
          />
          <FeaturedProviders
            providers={cards}
            categories={categories.map((category) => category.name)}
          />
        </Container>
      ) : null}

      {spotlight.length > 0 ? (
        <Container className="pt-16 sm:pt-24">
          <BlockHeading title="Sponsored vendors" lede="Portfolio checked and Verified vendors who pay to be shown here." />
          <Rail label="Sponsored vendors">
            {spotlight.map((provider) => (
              <div key={provider.id} className="w-[220px] shrink-0 snap-start sm:w-[250px]">
                <ProviderCard provider={provider} />
              </div>
            ))}
          </Rail>
        </Container>
      ) : null}

      {/* ================= Block 3b — discovery rows ==================
          Only the rows the marketplace has actually earned. With too few
          vendors this renders nothing at all, which is the intended state
          early on rather than a gap to fill. */}
      {rows.map((row) => (
        <Container key={row.spec.key} className="pt-16 sm:pt-24">
          <BlockHeading title={row.spec.title} lede={row.spec.lede} />
          <DiscoveryRail label={row.spec.title} vendors={row.vendors} />
        </Container>
      ))}

      {/* ================= Sponsored, mid page ========================= */}
      <Container className="pt-14 empty:hidden sm:pt-16">
        <AdList ads={middleAds} />
      </Container>

      {/* ================= Block 4 — cities ============================ */}
      {cities.length > 0 ? (
        <section className="mt-16 bg-sunken py-16 sm:mt-24 sm:py-24">
          <Container>
            <BlockHeading
              title="Browse by city"
              lede="Verified vendors close to home, sorted by distance from your postcode."
            />
            <Rail label="Cities">
              {cities.map((city) => (
                <Link
                  key={city.city}
                  href={`/${citySlug(city.city)}/salons`}
                  className="group relative w-[200px] shrink-0 snap-start overflow-hidden rounded-glam sm:w-[240px]"
                >
                  {city.image ? (
                    // Photos in our own library render even if the upload
                    // endpoint variable is unset; anything else is checked.
                    city.image.startsWith(`${brandMediaOrigin()}/`) ? (
                      <BrandImage
                        path={decodeURI(city.image.slice(brandMediaOrigin().length))}
                        alt=""
                        width={480}
                        height={360}
                        sizes="240px"
                        className="block aspect-[4/3] w-full object-cover transition duration-[320ms] ease-glam group-hover:scale-[1.03]"
                      />
                    ) : (
                    <GlamImage
                      src={city.image}
                      alt=""
                      width={480}
                      height={360}
                      sizes="240px"
                      className="block aspect-[4/3] w-full object-cover transition duration-[320ms] ease-glam group-hover:scale-[1.03]"
                    />
                    )
                  ) : (
                    <>
                      {/* No photograph for this city yet: the brand metal,
                          with its initial so the rail still reads as places. */}
                      <span
                        aria-hidden
                        className="block aspect-[4/3] w-full bg-placeholder transition duration-[320ms] ease-glam group-hover:scale-[1.03]"
                      />
                      <span
                        aria-hidden
                        className="absolute -top-2 right-3 font-display text-[96px] font-extrabold leading-none text-ink/10"
                      >
                        {city.label.slice(0, 1)}
                      </span>
                    </>
                  )}
                  {/* Name over the image, so the scrim is load-bearing and
                      stays fixed in both themes. */}
                  <span
                    aria-hidden
                    className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent"
                  />
                  <span className="absolute inset-x-0 bottom-0 p-3.5">
                    <span className="block text-sm font-bold text-white">
                      {city.label}
                    </span>
                    <span className="mt-0.5 block text-xs text-white/80">
                      {city.providerCount > 0
                        ? (prosLabel(city.providerCount) ?? "Taking bookings")
                        : "Vendors joining soon"}
                    </span>
                  </span>
                </Link>
              ))}
            </Rail>
          </Container>
        </section>
      ) : null}

      {/* ================= Block 5 — how it works ====================== */}
      <Container className="pt-16 sm:pt-24">
        <BlockHeading
          title="How it works"
          lede="Three steps from browsing to beautiful."
        />
        <ol className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
          {HOW_IT_WORKS.map((step, index) => (
            <li key={step.title}>
              <div className="relative overflow-hidden rounded-glam bg-placeholder">
                <BrandImage
                  path={HOW_IT_WORKS_IMAGE_PATHS[index]}
                  alt=""
                  width={640}
                  height={480}
                  sizes="(max-width: 640px) 100vw, 33vw"
                  className="block aspect-[4/3] w-full object-cover"
                />
                <span
                  aria-hidden
                  className="absolute left-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-cta text-on-cta"
                >
                  {step.icon}
                </span>
              </div>
              <p className="mt-5 font-display text-sm font-bold text-ink-muted" data-numeric>
                Step 0{index + 1}
              </p>
              <h3 className="mt-1 font-display text-xl font-bold tracking-[-0.02em] text-ink">
                {step.title}
              </h3>
              <p className="mt-1.5 text-[15px] text-ink-muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </Container>

      {/* ================= Guides ====================================== */}
      {guides.length > 0 ? (
        <Container className="pt-16 sm:pt-24">
          <BlockHeading
            title="Beauty guides"
            lede="Prices, timings and what to ask before you book."
            action={
              <Link href="/blog" className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-sunken px-4 text-sm font-semibold text-ink transition hover:bg-brand-100">
                All guides <ArrowRight size={14} weight="bold" aria-hidden />
              </Link>
            }
          />
          <ul className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
            {guides.map((post) => (
              <li key={post.slug}>
                <BlogCard post={post} />
              </li>
            ))}
          </ul>
        </Container>
      ) : null}

      {/* ================= Promises ==================================== */}
      {/* Where a marketplace would show customer reviews. GLAMNET does not
          have enough yet to show honestly, so it shows what it guarantees. */}
      <section className="mt-16 bg-sunken py-16 sm:mt-24 sm:py-24">
        <Container>
          <BlockHeading
            title="Why book through GLAMNET"
            lede="Three promises that hold for every booking, with every vendor."
          />
          <ul className="grid gap-4 md:grid-cols-3">
            {PROMISES.map((promise) => (
              <li
                key={promise.title}
                className="rounded-glam-lg bg-surface p-7"
              >
                <span
                  aria-hidden
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-cta text-on-cta"
                >
                  {promise.icon}
                </span>
                <h3 className="mt-6 font-display text-xl font-bold tracking-[-0.02em] text-ink">
                  {promise.title}
                </h3>
                <p className="mt-1.5 text-[15px] text-ink-muted">{promise.body}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* ================= FAQ ========================================= */}
      <Container className="pt-16 sm:pt-24">
        <JsonLd data={faqLd(faqs)!} />
        <BlockHeading title="Questions, answered" lede="The short version of how GLAMNET works." />
        <div className="divide-y divide-line border-y border-line">
          {faqs.map((faq) => (
            <details key={faq.question} className="group py-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-ink">
                <h3 className="text-[17px] font-semibold">{faq.question}</h3>
                <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sunken text-lg leading-none text-ink transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2.5 max-w-3xl text-[15px] leading-relaxed text-ink-muted">{faq.answer}</p>
            </details>
          ))}
        </div>
      </Container>

      {/* ================= Sponsored, above the sign-off =============== */}
      <Container className="pt-14 empty:hidden sm:pt-16">
        <AdList ads={bottomAds} />
      </Container>

      {/* ================= CTA band ==================================== */}
      <Container className="pt-16 sm:pt-24">
        {/*
          A black block in both themes — `on-dark` scopes the dark palette, so
          the copy, the CTA (which turns white) and the secondary pill all
          render their dark selves. The hairline keeps its edge visible on the
          black canvas of dark mode.
        */}
        <div className="on-dark overflow-hidden rounded-[28px] border border-line bg-black p-8 text-ink sm:p-14">
          <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-center">
            <div>
              <h2 className="font-display text-[2.25rem] font-extrabold leading-[1.02] tracking-[-0.04em] text-ink sm:text-[3.25rem]">
                Your next look, in the right hands
              </h2>
              <p className="mt-4 max-w-lg text-base text-ink-muted">
                Book a verified specialist in Black and Asian beauty, see the
                full price upfront, and pay only when you&rsquo;re happy. Are you
                a vendor? List your business free, with {percent(feeRates.repeatCommissionBps)} commission on
                clients you bring.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link
                  href="/salons"
                  className="inline-flex min-h-12 items-center gap-2 rounded-full bg-metal px-7 text-[15px] font-semibold text-metal-ink transition duration-[180ms] ease-glam active:scale-[0.98]"
                >
                  Find a vendor
                  <ArrowRight size={15} weight="bold" aria-hidden />
                </Link>
                <Link
                  href="/become-a-vendor"
                  className="inline-flex min-h-12 items-center rounded-full bg-sunken px-7 text-[15px] font-semibold text-ink transition duration-[180ms] ease-glam hover:bg-brand-100 active:scale-[0.98]"
                >
                  List your business free
                </Link>
              </div>
            </div>

            {/* Overlapping avatar stack. The overflow chip counts the
                vendors the stack could not show — a marketplace that
                inflates its own numbers here is contradicted by the search
                page one click away. */}
            <div className="flex items-center gap-3">
              <span aria-hidden className="flex -space-x-3">
                {cards.slice(0, 4).map((provider) => (
                  <GlamImage
                    key={provider.id}
                    src={provider.imageUrl}
                    alt=""
                    width={80}
                    height={80}
                    className="h-11 w-11 rounded-full object-cover ring-2 ring-black"
                  />
                ))}
                {stats.providerCount > 4 ? (
                  <span className="flex h-11 items-center rounded-full bg-sunken px-3 font-mono text-xs font-semibold text-ink ring-2 ring-black">
                    +{stats.providerCount - 4}
                  </span>
                ) : null}
              </span>
              <p className="text-sm text-ink-muted">
                {stats.providerCount >= SHOW_COUNTS_FROM ? (
                  <>
                    <span className="font-semibold text-ink">
                      {stats.providerCount}
                    </span>{" "}
                    vendors taking bookings across {stats.cityCount}{" "}
                    {stats.cityCount === 1 ? "city" : "cities"}
                  </>
                ) : (
                  "Vendors taking bookings now"
                )}
              </p>
            </div>
          </div>
        </div>
      </Container>
    </div>
  );
}

function SeeAll({ href }: { href: string }) {
  return (
    <Link
      href={href}
      className="tap-44 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-sunken px-4 text-sm font-semibold text-ink transition hover:bg-brand-100"
    >
      See all
      <ArrowRight size={14} weight="bold" aria-hidden />
    </Link>
  );
}

/** A hero trust figure: a filled icon, the figure, and what it means. */
function HeroFigure({
  icon,
  value,
  label,
}: {
  icon?: ReactNode;
  value: string;
  label: string;
}) {
  return (
    <div className="flex items-center gap-2">
      {icon ? (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cta text-on-cta">
          {icon}
        </span>
      ) : null}
      <div>
        <dt className="sr-only">{label}</dt>
        <dd>
          <span data-numeric className="text-sm font-semibold text-ink">
            {value}
          </span>{" "}
          <span className="text-sm text-ink-muted">{label}</span>
        </dd>
      </div>
    </div>
  );
}
