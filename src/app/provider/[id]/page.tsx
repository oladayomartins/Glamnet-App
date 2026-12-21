import Link from "next/link";
import { currentFeeRates, describeChanges, getScheduledFeeChange } from "@/lib/server/fee-config";
import { cardFeeLabel, percent } from "@/lib/domain/fee-rates";
import { releaseDuePayoutsQuietly } from "@/lib/server/escrow";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/server/prisma";
import { getProviderToday } from "@/lib/server/provider-today";
import { CalendarPanel } from "./calendar-panel";
import { TodayStrip } from "./today-strip";
import { AcceptingSwitch } from "./accepting-switch";
import { requireVendorPage } from "./access";
import { BioLink } from "@/components/bio-link";
import { siteUrl } from "@/lib/site";

/** The dashboard reads live figures, so it must not be prerendered. */
export const dynamic = "force-dynamic";

/** "Good morning" by the clock in the UK, where the vendors are. */
function greeting(now = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: "Europe/London",
    }).format(now),
  );
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

/**
 * Vendor PWA dashboard (spec §2, §6). Clients book a vendor directly from
 * their storefront, so there is no request inbox: new bookings arrive
 * confirmed and appear in the calendar.
 *
 * Laid out in order of urgency, because on a phone every section costs a
 * scroll: the booking switch, then today's numbers, the calendar, the bio
 * link, and a way to settings. Push and email preferences live on the
 * settings page, not here. The calendar also has a tab of its own.
 */
export default async function ProviderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const viewer = await requireVendorPage(id, `/provider/${id}`);
  // Payouts whose PIN was never given release 24h after the appointment
  // (policy §4.3); do it now rather than wait for the nightly job.
  // Today's figures are read after that, so they include anything it released;
  // everything else is asked for at the same time.
  const [rates, scheduledFees, provider, today] = await Promise.all([
    currentFeeRates(),
    getScheduledFeeChange(),
    prisma.provider.findUnique({
      where: { id },
      include: { hub: { select: { name: true, sector: true } } },
    }),
    (viewer.providerId === id ? releaseDuePayoutsQuietly({ providerId: id }) : Promise.resolve(0)).then(() =>
      getProviderToday(id),
    ),
  ]);

  if (!provider || !today) notFound();

  const isOwner = viewer.providerId === id;
  const firstName = provider.name.trim().split(/\s+/)[0];
  // Hub names usually carry their sector already ("London RM9"), and
  // "London RM9 · RM9" reads as a mistake.
  const area = provider.hub.name.includes(provider.hub.sector)
    ? provider.hub.name
    : `${provider.hub.name} · ${provider.hub.sector}`;

  return (
    <div className="space-y-6">
      <header>
        {isOwner ? null : (
          <Link
            href="/provider"
            className="inline-flex min-h-11 items-center text-sm text-ink-muted hover:text-ink"
          >
            ← All vendors
          </Link>
        )}
        <h1 className="font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">
          {isOwner ? `${greeting()}, ${firstName}` : provider.name}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-ink-muted">
          {/* A rating before any completed job is the default, not a score. */}
          {provider.completedBookings === 0 ? (
            <span className="rounded-full bg-sunken px-2.5 py-0.5 text-xs font-bold text-ink ring-1 ring-line">
              New on Glamnet
            </span>
          ) : null}
          <span>{area}</span>
          {provider.completedBookings > 0 ? (
            <>
              <span aria-hidden>·</span>
              <Link
                href={`/provider/${provider.id}/reviews`}
                data-numeric
                className="inline-flex min-h-11 items-center hover:text-ink"
              >
                {provider.rating.toFixed(1)}★ · {provider.completedBookings} completed
              </Link>
            </>
          ) : null}
          <span aria-hidden>·</span>
          <Link
            href={provider.slug ? `/pro/${provider.slug}` : "/provider/onboarding?step=storefront"}
            className="inline-flex min-h-11 items-center font-semibold text-ink underline-offset-4 hover:underline"
          >
            {provider.slug ? "View my storefront" : "Set up my storefront"}
          </Link>
        </div>
      </header>

      {isOwner && scheduledFees?.effectiveFrom ? (
        <div className="rounded-glam-lg border-l-4 border-warning bg-sunken p-5 sm:p-6">
          <p className="text-sm font-semibold text-ink">
            Fees change on{" "}
            {new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" }).format(
              scheduledFees.effectiveFrom,
            )}
          </p>
          <p className="mt-1 text-sm text-ink-muted">
            {describeChanges(rates, scheduledFees.rates)}. Bookings made before then keep today&rsquo;s rates.{" "}
            <Link href="/terms" className="font-semibold text-ink hover:underline">
              Terms &amp; Conditions
            </Link>
          </p>
        </div>
      ) : null}

      <AcceptingSwitch providerId={provider.id} initial={provider.isAcceptingWork} />

      <TodayStrip today={today} />

      <CalendarPanel providerId={provider.id} />

      <section id="bio-link" className="scroll-mt-20">
        {provider.slug ? (
          <BioLink
            origin={siteUrl().replace(/^https?:\/\//, "")}
            slug={provider.slug}
            commissionPct={percent(rates.repeatCommissionBps)}
            cardFeePct={cardFeeLabel(rates)}
          />
        ) : null}
        {provider.slug ? (
          <Link
            href={`/provider/${provider.id}/stats`}
            className="mt-3 flex min-h-16 items-center justify-between gap-3 rounded-glam-lg bg-sunken px-5 py-4 text-sm font-semibold text-ink transition duration-[180ms] ease-glam hover:bg-line"
          >
            See how your link is doing — views and bookings
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
          </Link>
        ) : (
          <Link
            href="/provider/onboarding?step=storefront"
            className="flex min-h-16 items-center rounded-glam-lg bg-sunken px-5 py-4 text-sm font-semibold text-ink transition duration-[180ms] ease-glam hover:bg-line"
          >
            Claim your storefront link to share in your Instagram and TikTok bio →
          </Link>
        )}
      </section>

      {provider.slug ? (
        <Link
          href={`/provider/${provider.id}/promote`}
          className="flex min-h-16 items-center justify-between gap-3 rounded-glam-lg bg-sunken px-5 py-4 transition duration-[180ms] ease-glam hover:bg-line"
        >
          <span>
            <span className="block font-semibold text-ink">Promote your storefront</span>
            <span className="block text-sm text-ink-muted">
              Get seen first in search, your city&rsquo;s directory or the home page
            </span>
          </span>
          <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
        </Link>
      ) : null}

      <Link
        href="/support#vendors"
        className="flex min-h-16 items-center justify-between gap-3 rounded-glam-lg bg-sunken px-5 py-4 transition duration-[180ms] ease-glam hover:bg-line"
      >
        <span>
          <span className="block font-semibold text-ink">Help & support</span>
          <span className="block text-sm text-ink-muted">
            Answers on verification, payouts and bookings — or message our team
          </span>
        </span>
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
      </Link>

      <Link
        href={`/provider/${provider.id}/settings`}
        className="flex min-h-16 items-center justify-between gap-3 rounded-glam-lg bg-sunken px-5 py-4 transition duration-[180ms] ease-glam hover:bg-line"
      >
        <span>
          <span className="block font-semibold text-ink">Settings</span>
          <span className="block text-sm text-ink-muted">
            Notifications, emails, storefront and working hours
          </span>
        </span>
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink">→</span>
      </Link>
    </div>
  );
}
