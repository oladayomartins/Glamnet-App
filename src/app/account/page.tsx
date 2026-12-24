import { LISTED_VENDOR } from "@/lib/domain/vendor-setup";
import Link from "next/link";
import { VerifiedBadge } from "@/components/verified-badge";
import { redirect } from "next/navigation";
import { CalendarBlank, CalendarCheck, LockKey, MagnifyingGlass, Star } from "@phosphor-icons/react/dist/ssr";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/server/prisma";
import { FLOW_LABELS, PROGRESS_EVENTS, flowOf, isLive, journeyStage, liveVersion, stageCopy } from "@/lib/domain/journey";
import { LiveBooking } from "@/components/live-booking";
import { CHECKOUT_UNFINISHED, PAID_BOOKING } from "@/lib/domain/booking-payment";
import { listCategories } from "@/lib/server/categories";
import { listDirectory } from "@/lib/server/storefront";
import { BookingTypeTag, EmptyState, SectionTitle, LifecycleChip } from "@/components/ui";
import { CampaignNotice } from "@/components/campaign-banner";
import { liveBanners } from "@/lib/server/admin/marketing";
import { GlamImage } from "@/components/glam-image";
import { formatCustomerDayTime, formatMoney } from "@/lib/format";
import { formatMiles, milesToKm } from "@/lib/domain/postcode";
import { NearYou } from "./near-you";
import { DetailsForm } from "./details-form";
import { PhotoPicker } from "./photo-picker";
import { PushPrompt } from "@/components/push-prompt";
import { MarketingEmails } from "@/components/marketing-emails";

export const dynamic = "force-dynamic";

/** The three ways a customer looks for one of their own bookings (§C-11). */
const TABS = [
  { key: "upcoming", label: "Upcoming" },
  { key: "past", label: "Past" },
  { key: "cancelled", label: "Cancelled" },
] as const;

type Tab = (typeof TABS)[number]["key"];

/** Where every signed-in user lands: their role decides what they see. */
export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const [user, { tab: requestedTab }] = await Promise.all([
    requireUser("/account"),
    searchParams,
  ]);

  // Every sign-in, sign-up and email link lands here, so this is where each
  // account type is sent to its own dashboard. The role was fixed at sign-up
  // and is read from the database, never from the URL. /provider picks the
  // storefront wizard, the review screen or the live dashboard for a vendor.
  if (user.role === "PROVIDER") redirect("/provider");
  if (user.role === "ADMIN") redirect("/admin");

  const tab: Tab = TABS.some((entry) => entry.key === requestedTab)
    ? (requestedTab as Tab)
    : "upcoming";

  const now = new Date();
  // Cancelled and disputed bookings leave the timeline entirely rather than
  // sitting in Past: a customer looking for what happened wants the ones that
  // happened.
  const closed = ["CANCELLED", "EXPIRED", "DISPUTED", "NO_SHOW"];
  // An appointment under way is still current, not past.
  const underWay = {
    status: { in: ["CONFIRMED", "ADDRESS_UNLOCKED", "PROVIDER_EN_ROUTE", "ARRIVED", "IN_PROGRESS", "COMPLETED"] },
    reservedUntilAt: { gt: now },
  };
  const tabFilter =
    tab === "cancelled"
      ? { status: { in: closed } }
      : tab === "past"
        ? {
            status: { notIn: closed },
            appointmentStartAt: { lt: now },
            AND: { NOT: underWay },
          }
        : {
            status: { notIn: closed },
            OR: [{ appointmentStartAt: { gte: now } }, underWay],
          };

  // One round of lookups. Nearby vendors wait only for the customer's own
  // record (they need its postcode); nothing else waits for anything.
  const customerPromise = user.customerId
    ? prisma.customer.findUnique({ where: { id: user.customerId } })
    : Promise.resolve(null);
  const [bookings, customer, categories, everBooked, nearby, saved, account, [campaign], unpaid] = await Promise.all([
    user.customerId
      ? prisma.booking.findMany({
          where: { customerId: user.customerId, ...tabFilter, ...PAID_BOOKING },
          // Upcoming reads forwards from now; the other two read backwards
          // from the most recent.
          orderBy: { appointmentStartAt: tab === "upcoming" ? "asc" : "desc" },
          take: 20,
          include: {
            items: true,
            provider: { select: { name: true } },
            events: PROGRESS_EVENTS,
            _count: { select: { events: true } },
          },
        })
      : Promise.resolve([]),
    customerPromise,
    listCategories(),
    user.customerId ? prisma.booking.count({ where: { customerId: user.customerId, ...PAID_BOOKING } }) : Promise.resolve(0),
    // Vendors near the remembered postcode, for the first thing on the page.
    customerPromise.then(async (customer) =>
      customer?.latitude != null && customer.longitude != null
        ? (await listDirectory({ near: { lat: customer.latitude, lng: customer.longitude }, radiusKm: milesToKm(10) })).slice(0, 4)
        : [],
    ),
    // Saved vendors, newest first. Only live storefronts are listed: a vendor
    // who has paused or been unapproved since cannot be booked, so linking to
    // them would be a dead end wearing a heart.
    user.customerId
      ? prisma.savedVendor.findMany({
          where: {
            customerId: user.customerId,
            provider: { ...LISTED_VENDOR, isAcceptingWork: true, slug: { not: null } },
          },
          orderBy: { createdAt: "desc" },
          take: 8,
          select: {
            provider: {
              select: { id: true, name: true, slug: true, avatarUrl: true, workspaceSector: true, hub: { select: { city: true, sector: true } } },
            },
          },
        })
      : Promise.resolve([]),
    prisma.appUser.findUnique({ where: { id: user.appUserId }, select: { marketingOptOutAt: true } }),
    liveBanners("CUSTOMER"),
    // Checkouts still being paid for: not bookings, but the customer needs a
    // way back to finish.
    user.customerId
      ? prisma.booking.findMany({
          where: {
            customerId: user.customerId,
            status: "ACCEPTED",
            paymentStatus: { in: CHECKOUT_UNFINISHED },
            appointmentStartAt: { gte: now },
          },
          orderBy: { bookingCreatedAt: "desc" },
          take: 5,
          select: { id: true, appointmentStartAt: true, provider: { select: { name: true } } },
        })
      : Promise.resolve([]),
  ]);
  const firstName = (customer?.name ?? "").trim().split(/\s+/)[0] || "there";
  const nearQuery = customer?.postcode ? `&near=${encodeURIComponent(customer.postcode)}` : "";

  return (
    <div data-page-width="wide" className="space-y-10 pb-6">
      {/* --- Welcome + find vendors ------------------------------------------ */}
      <section className="on-dark overflow-hidden rounded-glam-lg bg-black p-6 ring-1 ring-line sm:p-10">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-muted">Your GLAMNET</p>
        <h1 className="mt-3 max-w-3xl font-display text-[2.25rem] font-extrabold leading-[0.98] tracking-[-0.045em] text-ink sm:text-[3.25rem]">
          Hi {firstName}, who are we booking today?
        </h1>
        <p className="mt-4 max-w-xl text-base text-ink-muted">
          Verified independent vendors near you, with real availability. Your card is only held, and paid when
          you&rsquo;re happy.
        </p>
        <div className="mt-8 max-w-2xl">
          <NearYou savedPostcode={customer?.postcode ?? ""} />
        </div>
      </section>

      <CampaignNotice campaign={campaign ?? null} />

      {/* --- Categories ---------------------------------------------------- */}
      <section>
        <SectionTitle hint={<Link href="/salons" className="hover:text-ink">See everyone →</Link>}>
          Browse by specialty
        </SectionTitle>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {categories.map((category) => (
            <Link
              key={category.slug}
              href={`/salons?hub=${category.slug}${nearQuery}`}
              className="rounded-glam-lg bg-sunken p-4 transition duration-[180ms] ease-glam hover:bg-line active:scale-[0.98] sm:p-5"
            >
              <span aria-hidden className="text-3xl">{category.emoji}</span>
              <span className="mt-3 block font-display text-base font-extrabold leading-tight tracking-[-0.02em] text-ink">{category.name}</span>
              <span className="mt-1 block text-xs text-ink-muted">{category.blurb}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* --- Saved ----------------------------------------------------------
          Only rendered once there is something in it: an empty "Saved" shelf
          on every visit is a reminder of a feature, not a use of one. */}
      {saved.length > 0 ? (
        <section>
          <SectionTitle hint={`${saved.length} saved`}>Saved vendors</SectionTitle>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {saved.map(({ provider }) => (
              <Link
                key={provider.id}
                href={`/pro/${provider.slug}`}
                className="rounded-glam-lg bg-sunken p-4 transition duration-[180ms] ease-glam hover:bg-line active:scale-[0.98]"
              >
                <GlamImage
                  src={provider.avatarUrl}
                  alt={provider.name}
                  width={160}
                  height={160}
                  className="h-14 w-14 rounded-full object-cover"
                />
                <span className="mt-3 block truncate font-display text-[15px] font-extrabold leading-tight tracking-[-0.02em] text-ink">
                  {provider.name}
                </span>
                <span className="mt-0.5 block truncate text-xs text-ink-muted">
                  {provider.hub.city} · {provider.workspaceSector || provider.hub.sector}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* --- Near you -------------------------------------------------------- */}
      {nearby.length > 0 ? (
        <section>
          <SectionTitle
            hint={
              <Link href={`/salons?near=${encodeURIComponent(customer!.postcode)}`} className="hover:text-ink">
                See all near {customer!.postcode} →
              </Link>
            }
          >
            Vendors near you
          </SectionTitle>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {nearby.map((vendor) => (
              <li key={vendor.id}>
                <Link
                  href={`/pro/${vendor.slug}?via=directory`}
                  className="group block"
                >
                  <div className="relative aspect-[4/3] overflow-hidden rounded-glam-lg bg-sunken">
                    <GlamImage
                      src={vendor.lookbook[0] ?? vendor.avatarUrl}
                      alt={`Work by ${vendor.name}`}
                      width={480}
                      height={360}
                      sizes="(max-width: 640px) 100vw, 25vw"
                      className="h-full w-full object-cover transition duration-500 ease-glam group-hover:scale-[1.04]"
                    />
                    {vendor.distanceKm !== null ? (
                      <span data-numeric className="absolute left-3 top-3 rounded-full bg-obsidian/85 px-2.5 py-1 text-xs font-semibold text-on-obsidian">
                        {formatMiles(vendor.distanceKm)}
                      </span>
                    ) : null}
                  </div>
                  <div className="pt-3">
                    <p className="flex items-center gap-1.5 font-display font-extrabold tracking-[-0.02em] text-ink group-hover:underline group-hover:underline-offset-4">
                      {vendor.name}
                      <VerifiedBadge verified={vendor.isVerified} portfolioChecked={vendor.portfolioChecked} size={14} />
                    </p>
                    <p className="mt-1 flex items-center justify-between text-xs text-ink-muted">
                      <span className="flex items-center gap-1" data-numeric>
                        <Star size={12} weight="fill" className="text-accent-500" aria-hidden />
                        {vendor.rating.toFixed(1)} · {vendor.sector}
                      </span>
                      {vendor.fromMinor !== null ? (
                        <span data-numeric className="font-bold text-ink">from {formatMoney(vendor.fromMinor)}</span>
                      ) : null}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* --- How it works, until the first booking ------------------------- */}
      {everBooked === 0 ? (
        <section className="grid gap-4 sm:grid-cols-3">
          {[
            { icon: MagnifyingGlass, title: "Find your vendor", body: "Browse by specialty and postcode — their looks, menus and reviews." },
            { icon: CalendarCheck, title: "Book a real slot", body: "Pick a time from their own calendar. Your card is only held." },
            { icon: LockKey, title: "Pay with your PIN", body: "Happy with the result? Give your vendor your 4-digit PIN and they're paid." },
          ].map(({ icon: Icon, title, body }, index) => (
            <div key={title} className="rounded-glam-lg bg-sunken p-5 sm:p-6">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-cta text-on-cta">
                <Icon size={22} weight="bold" aria-hidden />
              </span>
              <p className="mt-5 font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">Step 0{index + 1}</p>
              <p className="mt-1 font-display text-xl font-extrabold tracking-[-0.03em] text-ink">{title}</p>
              <p className="mt-1.5 text-sm text-ink-muted">{body}</p>
            </div>
          ))}
        </section>
      ) : null}

      <section>
        <SectionTitle hint={`${bookings.length} shown`}>Your bookings</SectionTitle>

        {unpaid.map((checkout) => (
          <Link
            key={checkout.id}
            href={`/bookings/${checkout.id}`}
            className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-glam-lg border border-dashed border-ink-muted/50 px-4 py-4 transition duration-[180ms] ease-glam hover:bg-sunken sm:px-5"
          >
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink">Not booked yet: payment needed</span>
              <span className="mt-1 block text-xs text-ink-muted">
                {formatCustomerDayTime(checkout.appointmentStartAt)}
                {checkout.provider ? ` · ${checkout.provider.name}` : ""}
              </span>
            </span>
            <span className="text-sm font-bold text-ink">Finish paying →</span>
          </Link>
        ))}

        <div
          className="mb-3 flex flex-wrap gap-2"
          role="tablist"
          aria-label="Booking history"
        >
          {TABS.map((entry) => (
            <Link
              key={entry.key}
              href={`/account?tab=${entry.key}`}
              role="tab"
              aria-selected={tab === entry.key}
              className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold transition duration-[180ms] ease-glam ${
                tab === entry.key
                  ? "bg-cta text-on-cta"
                  : "bg-sunken text-ink hover:bg-line"
              }`}
            >
              {entry.label}
            </Link>
          ))}
        </div>

        {bookings
          .filter((booking) => isLive(booking, now) && booking.reservedUntilAt > now)
          .slice(0, 3)
          .map((booking) => (
            <LiveBooking
              key={booking.id}
              bookingId={booking.id}
              version={liveVersion({ ...booking, eventCount: booking._count.events })}
              live
            />
          ))}

        {bookings.length === 0 ? (
          <EmptyState
            icon={<CalendarBlank size={24} weight="light" />}
            title={
              tab === "upcoming"
                ? "Nothing booked yet"
                : tab === "past"
                  ? "No completed bookings"
                  : "Nothing cancelled"
            }
            action={
              <Link
                href={customer?.postcode ? `/salons?near=${encodeURIComponent(customer.postcode)}` : "/salons"}
                className="inline-flex min-h-12 items-center rounded-full bg-cta px-6 text-[15px] font-bold text-on-cta active:scale-[0.98]"
              >
                Find a vendor
              </Link>
            }
          >
            {tab === "upcoming"
              ? "When you book someone, the appointment and its live status appear here."
              : "Bookings move into this tab once they are behind you."}
          </EmptyState>
        ) : (
          <div className="space-y-2">
            {bookings.map((booking) => (
              <Link
                key={booking.id}
                href={`/bookings/${booking.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-glam-lg bg-sunken px-4 py-4 transition duration-[180ms] ease-glam hover:bg-line sm:px-5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <BookingTypeTag bookingType={booking.bookingType} size="sm" />
                    <LifecycleChip
                      status={journeyStage(booking, booking.events)}
                      label={
                        stageCopy(flowOf(booking.serviceLocation), journeyStage(booking, booking.events), "CUSTOMER")?.label
                      }
                    />
                    <span className="text-sm font-semibold text-ink">
                      {formatCustomerDayTime(booking.appointmentStartAt)}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-ink-muted">
                    {booking.items.map((item) => item.name).join(" + ")}
                    {booking.provider ? ` · ${booking.provider.name}` : " · awaiting vendor"}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-muted">{FLOW_LABELS[flowOf(booking.serviceLocation)].CUSTOMER}</p>
                </div>
                <span data-numeric className="font-display text-base font-extrabold tracking-[-0.02em] text-ink">
                  {formatMoney(booking.totalInvoicePriceMinor + booking.tipMinor - booking.discountMinor)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* --- Details ---------------------------------------------------------- */}
      <PushPrompt audience="CUSTOMER" />
      <MarketingEmails
        initiallySubscribed={!account?.marketingOptOutAt}
      />

      <section id="details" className="scroll-mt-24 grid gap-6 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
          <SectionTitle>Your details</SectionTitle>
          <div className="mb-5">
            <PhotoPicker
              initial={customer?.avatarUrl ? { url: customer.avatarUrl, fileId: customer.avatarFileId } : null}
            />
          </div>
          <DetailsForm name={customer?.name ?? ""} phone={customer?.phone ?? ""} email={user.email} />
        </div>
        <div className="flex flex-col justify-between gap-4 rounded-glam-lg bg-sunken p-5 sm:p-6">
          <div>
            <p className="font-display text-lg font-extrabold tracking-[-0.02em] text-ink">Need a hand?</p>
            <p className="mt-1 text-sm text-ink-muted">
              Every booking has a 24-hour window to raise a problem after it&rsquo;s finished.
            </p>
          </div>
          <form action="/auth/sign-out" method="post">
            <button type="submit" className="text-sm font-semibold text-ink-muted hover:text-ink">
              Sign out
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
