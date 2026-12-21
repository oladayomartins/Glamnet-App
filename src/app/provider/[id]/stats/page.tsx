import Link from "next/link";
import { notFound } from "next/navigation";
import { ChartBar } from "@phosphor-icons/react/dist/ssr";
import { prisma } from "@/lib/server/prisma";
import { storefrontStats } from "@/lib/server/storefront-stats";
import { EmptyState, SectionTitle } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { parseStatPeriod, STAT_PERIODS, type SourceTotals } from "@/lib/domain/storefront-stats";
import { requireVendorPage } from "../access";

export const dynamic = "force-dynamic";

const dayLabel = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Storefront stats: views of the vendor's storefront split by where people
 * came from — their own shared link or GLAMNET's directory — and how many of
 * those turned into bookings and money.
 */
export default async function StorefrontStatsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ period?: string }>;
}) {
  const [{ id }, { period: raw }] = await Promise.all([params, searchParams]);
  await requireVendorPage(id, `/provider/${id}/stats`);
  const provider = await prisma.provider.findUnique({ where: { id }, select: { id: true, slug: true } });
  if (!provider) notFound();

  const period = parseStatPeriod(raw);
  const stats = await storefrontStats(id, STAT_PERIODS[period]);
  const peak = Math.max(1, ...stats.days.map((day) => day.link + day.directory));
  const nothingYet = stats.total.views === 0 && stats.total.bookings === 0;

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/provider/${id}`} className="inline-flex min-h-11 items-center text-sm text-ink-muted hover:text-ink">
          ← Dashboard
        </Link>
        <h1 className="mt-2 font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">Storefront stats</h1>
        <p className="mt-3 max-w-2xl text-[15px] text-ink-muted">
          How many people looked at your storefront, where they came from, and how many booked. Your own visits
          aren&rsquo;t counted.
        </p>
      </div>

      <nav className="inline-flex max-w-full gap-1 rounded-full bg-sunken p-1" aria-label="Period">
        {(Object.keys(STAT_PERIODS) as (keyof typeof STAT_PERIODS)[]).map((key) => (
          <Link
            key={key}
            href={`/provider/${id}/stats?period=${key}`}
            aria-current={period === key ? "page" : undefined}
            className={`inline-flex min-h-10 items-center whitespace-nowrap rounded-full px-3 text-sm font-semibold transition duration-[180ms] ease-glam sm:px-4 ${
              period === key ? "bg-cta text-on-cta" : "text-ink-muted hover:text-ink"
            }`}
          >
            Last {STAT_PERIODS[key]} days
          </Link>
        ))}
      </nav>

      {nothingYet ? (
        <EmptyState icon={<ChartBar size={24} weight="light" />}>
          No visits yet in this period. Put your booking link in your Instagram or TikTok bio — it&rsquo;s on your{" "}
          <Link href={`/provider/${id}#bio-link`} className="font-semibold text-ink underline underline-offset-2">
            dashboard
          </Link>{" "}
          — and visits will show here.
        </EmptyState>
      ) : (
        <>
          <SourceCard title="All together" hint={`Last ${STAT_PERIODS[period]} days`} totals={stats.total} hero />

          <div className="grid gap-3 md:grid-cols-2">
            <SourceCard
              title="Your own link"
              hint="Bio, WhatsApp, anywhere you shared it"
              totals={stats.link}
              swatch="bg-ink"
            />
            <SourceCard
              title="GLAMNET directory"
              hint="Clients who found you on GLAMNET"
              totals={stats.directory}
              swatch="bg-ink-muted"
            />
          </div>

          <section>
            <SectionTitle hint="Views per day">Visits</SectionTitle>
            <div className="rounded-glam-lg bg-sunken p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap gap-4 text-xs text-ink-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-ink" /> Your link
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-ink-muted" /> Directory
                </span>
              </div>
              <ol
                className="flex h-56 items-end gap-[3px] sm:gap-1"
                aria-label={`Storefront views per day over the last ${STAT_PERIODS[period]} days`}
              >
                {stats.days.map((day) => {
                  const total = day.link + day.directory;
                  const label = `${dayLabel.format(new Date(`${day.date}T00:00:00Z`))}: ${total} ${total === 1 ? "view" : "views"} (${day.link} from your link, ${day.directory} from the directory)${day.bookings ? `, ${day.bookings} ${day.bookings === 1 ? "booking" : "bookings"}` : ""}`;
                  return (
                    <li key={day.date} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={label}>
                      <span className="sr-only">{label}</span>
                      {/* Stacked, with a 1px gap between the two sources. */}
                      <span
                        aria-hidden
                        className="block w-full rounded-t-[4px] bg-ink-muted"
                        style={{ height: `${(day.directory / peak) * 100}%` }}
                      />
                      {day.link && day.directory ? <span aria-hidden className="block h-px w-full" /> : null}
                      <span
                        aria-hidden
                        className={`block w-full bg-ink ${day.directory ? "" : "rounded-t-[4px]"}`}
                        style={{ height: `${(day.link / peak) * 100}%` }}
                      />
                    </li>
                  );
                })}
              </ol>
              <div className="mt-2 flex justify-between text-[11px] text-ink-muted" aria-hidden>
                <span>{dayLabel.format(new Date(`${stats.days[0].date}T00:00:00Z`))}</span>
                <span>Today</span>
              </div>
            </div>
          </section>

          <p className="text-xs text-ink-muted">
            A view is one visit to your storefront page. Bookings are storefront bookings made in the period (own link
            and directory), and earned is what you&rsquo;re paid for the ones already completed. Requests sent out to
            several vendors aren&rsquo;t included.
          </p>
        </>
      )}
    </div>
  );
}

function SourceCard({
  title,
  hint,
  totals,
  swatch,
  hero = false,
}: {
  title: string;
  hint: string;
  totals: SourceTotals;
  swatch?: string;
  hero?: boolean;
}) {
  return (
    <div className={`rounded-glam-lg p-5 sm:p-6 ${hero ? "on-dark bg-black ring-1 ring-line" : "bg-sunken"}`}>
      <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
        {swatch ? <span aria-hidden className={`h-2.5 w-2.5 rounded-sm ${swatch}`} /> : null}
        {title}
      </p>
      <p className="mt-0.5 text-xs text-ink-muted">{hint}</p>
      <dl className={`mt-5 grid grid-cols-2 gap-x-3 gap-y-4 ${hero ? "sm:mt-6 sm:grid-cols-4" : ""}`} data-numeric>
        <div>
          <dt className="text-xs text-ink-muted">Views</dt>
          <dd className={`font-display text-4xl font-extrabold leading-none tracking-[-0.04em] text-ink ${hero ? "sm:text-6xl" : ""}`}>{totals.views}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Bookings</dt>
          <dd className={`font-display text-4xl font-extrabold leading-none tracking-[-0.04em] text-ink ${hero ? "sm:text-6xl" : ""}`}>{totals.bookings}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Booked</dt>
          <dd className={hero ? "font-display text-2xl font-extrabold tracking-[-0.03em] text-ink sm:text-3xl" : "text-sm font-semibold text-ink"}>
            {totals.conversionPct === null ? "—" : `${totals.conversionPct}% of views`}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-muted">Earned</dt>
          <dd className={hero ? "font-display text-2xl font-extrabold tracking-[-0.03em] text-ink sm:text-3xl" : "text-sm font-semibold text-ink"}>{formatMoney(totals.earnedMinor)}</dd>
        </div>
      </dl>
    </div>
  );
}
