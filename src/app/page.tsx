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
        "Yes. Short-notice requests go out to nearby vendors who are actually free, and the first to accept takes the booking. A short-notice surcharge applies inside the emergency window and is shown upfront before you confirm.",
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

  const cards: ProviderCardData[] = providers.map((provider) => ({
    id: provider.id,
    name: provider.name,
    // A live storefront is where the booking happens now; vendors without
    // one yet still have their broadcast profile.
    href: provider.storefrontSlug
      ? `/pro/${provider.storefrontSlug}?via=directory`
      : `/providers/${provider.id}`,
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
  }));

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
        The banner is 8:3 with the subject on the right and deliberate cream
        negative space on the left, so the copy sits in space the photograph
        already left for it. No scrim: the left third measures 227 mean
        luminance and 191 at its darkest, which puts dark ink at 7.75:1 even
        at the worst point — a black wash would only destroy the composition
        that makes that true.

        The band is a light region in both themes, so it scopes the light
        palette. Without that, dark mode would invert the copy and the search
        bar to their dark selves on top of a cream photograph.
      */}
      <section
        /*
          A floor on the band's height, and the copy centred in it. The bar's
          panels float, so the bar never changes height and this is the only
          thing deciding the crop.

          37rem is arithmetic, not taste. `cover` scales an 8:3 source to the
          band's height, so the fraction of the picture still visible is
          540 / bandHeight at a 1440 viewport: 688px showed 78% of it and cut
          the subject at the right edge, 592px shows 91% — the whole
          composition, mirror and dressing table included, which is the
          framing in the reference.
        */
        className="on-light relative bg-[var(--glam-hero-ground)] text-ink lg:flex lg:min-h-[37rem] lg:items-center"
      >
        {/*
          The photograph runs the full width of the band from `lg`, with the
          copy over the cream negative space the composition already leaves on
          the left. That is the arrangement the band was designed around; it
          was given its own 46% column for a while because the booking module
          made the band tall enough to zoom an 8:3 photograph in until the
          subject walked across the words.

          The band's HEIGHT is what governs that crop, so the height is what
          is controlled instead: an open step scrolls inside a capped panel
          rather than growing the band, and everything above is trimmed to
          keep the band near 2:1 on a desktop — about the proportion the
          picture was shot for. There is a measurement in the commit.
        */}
        {/*
          Desktop only, in two arrangements, and the switch between them is
          measured rather than chosen by eye.

          From 1400px the photograph runs the full width of the band with the
          copy over the cream negative space the composition already leaves on
          the left — the arrangement the picture was shot for. Below that it
          takes its own right-hand column instead. The reason is the crop: the
          source is 8:3, the band is about 684px tall, and `cover` therefore
          shows less and less of the source width as the viewport narrows —
          79% at 1440, 70% at 1280, 57% at 1024. Every percent lost walks the
          subject further left, into the words. Reading the pixels actually
          behind the copy gives 5.4:1 at 1440 and 3.3:1 at 1280, so 1400 is
          roughly where the full-bleed version stops being readable.

          `lazy` rather than `priority`: an eager image inside a
          `display: none` wrapper is still fetched, so priority would download
          a hero for every phone that never shows one.
        */}
        <div className="hero-picture pointer-events-none hidden lg:block">
          <BrandImage
            path={HERO_IMAGE_PATH}
            alt="A client with fresh braids and evening makeup at home"
            width={1600}
            height={600}
            sizes="(max-width: 1399px) 46vw, 100vw"
            className="h-full w-full object-cover"
          />
          {/* Column arrangement: a narrow fade so the picture's left edge is
              a join rather than a cut. */}
          <div
            aria-hidden
            className="hero-fade-edge absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-[var(--glam-hero-ground)] to-transparent"
          />
          {/*
            Full-bleed arrangement: a wash of the band's own ground colour
            across the left, gone before it reaches the subject. Not a scrim
            over the photograph — the same cream the photograph already has
            there, held steady so the copy's contrast does not depend on how
            far the crop happens to zoom at a given width.
          */}
          <div
            aria-hidden
            className="hero-fade-wash absolute inset-y-0 left-0 w-[62%] bg-gradient-to-r from-[var(--glam-hero-ground)] from-45% to-transparent"
          />
        </div>

        <Container className="relative pb-7 pt-8 lg:py-8 xl:py-10">
          {/*
            The copy column is wide rather than clamped to `max-w-lg`: a narrow
            column inside a full-bleed band reads as floating in the middle of
            the cream instead of sitting on the page grid. It stops short of
            the photograph's column at every width — 34rem is inside the 54%
            left half from 1024px up, and the extra 2rem at `xl` still is.
          */}
          <div className="max-w-[var(--glam-hero-col)]">
            <p className="flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.16em] text-ink-muted">
              {/* Jade means live. One breathing dot, and the words carry the
                  meaning on their own if the motion is switched off. */}
              <span
                aria-hidden
                className="breathe h-2 w-2 rounded-full bg-normal"
              />
              {SITE_TAGLINE}
            </p>

            {/* 800, which is heavier than Instrument Sans could go at all —
                the reason the display family exists. */}
            <h1 className="mt-4 font-display text-[2.6rem] font-extrabold leading-[1.02] tracking-[-0.035em] text-ink sm:text-[3.4rem] lg:text-[3.75rem]">
              Beauty vendors who know your hair, your skin, your culture
            </h1>

            {/* Two lengths. On a phone the full paragraph pushes the search
                bar off the first screen, so phones get the specialisms only;
                the promises it drops are on the page further down.
                Neither length ends on the old "real availability, one honest
                price, paid only when you're happy" any more: the figures
                directly beneath say verified, PIN and same-day, so the
                sentence was repeating the row it sits on top of. Dropping it
                is what makes room for photography and decor without the hero
                growing. */}
            <p className="mt-5 max-w-lg text-base text-ink-muted sm:hidden">
              Braids, fades, Asian bridal, gele, BIAB, massage, event
              photography and decor, from verified independent vendors.
            </p>
            <p className="mt-5 hidden max-w-lg text-base text-ink-muted sm:block">
              Braids, twists, fades, Asian bridal, gele, BIAB, massage, plus
              event photography and decor from verified independent vendors who
              specialise in Black and Asian beauty and celebrations — at their
              home salon, studio or chair, or at your door.
            </p>
          </div>

          {/*
            The bar is deliberately wider than the words above it. A measure
            that suits a headline is too narrow for a control holding a field,
            a town and a button — below `lg` those stack and the width is moot,
            and from `lg` the extra 4rem still lands on the photograph's cream
            half, well clear of the subject.
          */}
          <div className="mt-6 max-w-[var(--glam-hero-col)]">
            <BookingLauncher
              areas={areas}
              hints={searchHints}
              thresholdMinutes={thresholdMinutes}
            />
          </div>

          <div className="max-w-[34rem] xl:max-w-[38rem]">

            <Link
              href="/salons"
              className="tap-44 mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-ink underline-offset-4 hover:underline"
            >
              Or browse every salon, chair and studio near you
              <ArrowRight size={14} weight="bold" aria-hidden />
            </Link>

            {/* Trust figures. Real counts, never rounded up. */}
            <dl className="mt-5 flex max-w-[var(--glam-hero-col)] flex-wrap items-center gap-x-7 gap-y-3">
              <HeroFigure
                icon={<ShieldCheck size={15} weight="fill" aria-hidden />}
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
                icon={<LockKey size={15} weight="fill" aria-hidden />}
                value="PIN"
                label="Paid when service is completed"
              />
              <HeroFigure
                icon={<Lightning size={15} weight="fill" aria-hidden />}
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
        </Container>

      </section>

      {/* ================= Announcements and sponsored slot ============= */}
      <Container className="space-y-4 pt-8 empty:hidden">
        <CampaignNotice campaign={campaign ?? null} />
        <AdList ads={bannerAds} />
      </Container>

      {/* ================= Block 2 — service categories ================ */}
      {categories.length > 0 ? (
        <Container className="pt-14 sm:pt-16">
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
                      className="block aspect-[4/3] w-full bg-metal"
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
        <Container className="pt-14 sm:pt-16">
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
        <Container className="pt-14 sm:pt-16">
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
        <Container key={row.spec.key} className="pt-14 sm:pt-16">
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
        <section className="mt-14 bg-sunken py-14 sm:mt-16 sm:py-16">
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
                        className="block aspect-[4/3] w-full bg-metal transition duration-[320ms] ease-glam group-hover:scale-[1.03]"
                      />
                      <span
                        aria-hidden
                        className="absolute -top-2 right-3 font-display text-[96px] font-extrabold leading-none text-black/10"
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
      <Container className="pt-14 sm:pt-16">
        <BlockHeading
          title="How it works"
          lede="Three steps from browsing to beautiful."
        />
        <ol className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
          {HOW_IT_WORKS.map((step, index) => (
            <li key={step.title}>
              <div className="relative overflow-hidden rounded-glam bg-metal">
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
                  className="absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-glam-sm bg-surface/90 text-brand-700 backdrop-blur"
                >
                  {step.icon}
                </span>
              </div>
              <p className="mt-3.5 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-ink-muted">
                Step 0{index + 1}
              </p>
              <h3 className="mt-1.5 font-display text-lg font-semibold text-ink">
                {step.title}
              </h3>
              <p className="mt-1.5 text-[15px] text-ink-muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </Container>

      {/* ================= Guides ====================================== */}
      {guides.length > 0 ? (
        <Container className="pt-14 sm:pt-16">
          <BlockHeading
            title="Beauty guides"
            lede="Prices, timings and what to ask before you book."
            action={
              <Link href="/blog" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent-700 hover:underline">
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
      <section className="mt-14 bg-sunken py-14 sm:mt-16 sm:py-16">
        <Container>
          <BlockHeading
            title="Why book through GLAMNET"
            lede="Three promises that hold for every booking, with every vendor."
          />
          <ul className="grid gap-4 md:grid-cols-3">
            {PROMISES.map((promise) => (
              <li
                key={promise.title}
                className="rounded-glam-lg border border-line bg-surface p-6"
              >
                <span
                  aria-hidden
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-accent-100 text-accent-700"
                >
                  {promise.icon}
                </span>
                <h3 className="mt-4 font-display text-lg font-semibold text-ink">
                  {promise.title}
                </h3>
                <p className="mt-1.5 text-[15px] text-ink-muted">{promise.body}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* ================= FAQ ========================================= */}
      <Container className="pt-14 sm:pt-16">
        <JsonLd data={faqLd(faqs)!} />
        <BlockHeading title="Questions, answered" lede="The short version of how GLAMNET works." />
        <div className="divide-y divide-line rounded-glam-lg border border-line bg-surface">
          {faqs.map((faq) => (
            <details key={faq.question} className="group p-5">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-3 font-semibold text-ink">
                <h3 className="text-[16px]">{faq.question}</h3>
                <span aria-hidden className="mt-0.5 text-accent-700 transition group-open:rotate-45">+</span>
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
      <Container className="pt-14 sm:pt-16">
        {/*
          A warm gradient band, in the brand's own champagne and rose rather
          than a borrowed accent. Not the metal gradient: that is reserved for
          the single primary action, which is the button sitting on top of it.
        */}
        <div className="overflow-hidden rounded-glam-lg border border-accent-500/40 bg-[radial-gradient(80%_120%_at_0%_0%,color-mix(in_oklab,var(--glam-gold)_22%,transparent),transparent_70%)] bg-surface p-8 sm:p-12">
          <div className="grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-center">
            <div>
              <h2 className="font-display text-3xl font-bold tracking-[-0.02em] text-ink sm:text-4xl">
                Your next look, in the right hands
              </h2>
              <p className="mt-3 max-w-lg text-[15px] text-ink-muted">
                Book a verified specialist in Black and Asian beauty, see the
                full price upfront, and pay only when you&rsquo;re happy. Are you
                a vendor? List your business free, with {percent(feeRates.repeatCommissionBps)} commission on
                clients you bring.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link
                  href="/salons"
                  className="inline-flex min-h-11 items-center gap-2 rounded-full bg-metal px-6 text-sm font-bold text-metal-ink transition duration-[180ms] ease-glam active:scale-[0.98]"
                >
                  Find a vendor
                  <ArrowRight size={15} weight="bold" aria-hidden />
                </Link>
                <Link
                  href="/become-a-vendor"
                  className="inline-flex min-h-11 items-center rounded-full bg-surface px-6 text-sm font-semibold text-ink ring-1 ring-line transition duration-[180ms] ease-glam hover:bg-sunken active:scale-[0.98]"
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
                    className="h-10 w-10 rounded-full object-cover ring-2 ring-surface"
                  />
                ))}
                {stats.providerCount > 4 ? (
                  <span className="flex h-10 items-center rounded-full bg-surface px-3 font-mono text-xs font-semibold text-ink ring-2 ring-surface">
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
      className="tap-44 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"
    >
      See all
      <ArrowRight size={14} weight="light" aria-hidden />
    </Link>
  );
}

/**
 * A hero trust figure.
 *
 * Uses the ordinary ink tokens, which is safe here precisely because the band
 * scopes the light palette — inside it they resolve to their light-mode values
 * in both themes, matching the cream the copy sits on.
 */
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
      {icon ? <span className="text-accent-700">{icon}</span> : null}
      <div>
        <dt className="sr-only">{label}</dt>
        <dd>
          <span data-numeric className="text-sm font-bold text-ink">
            {value}
          </span>{" "}
          <span className="text-sm text-ink-muted">{label}</span>
        </dd>
      </div>
    </div>
  );
}
