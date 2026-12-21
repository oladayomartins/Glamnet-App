import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DownloadSimple, Printer, Receipt } from "@phosphor-icons/react/dist/ssr";
import { prisma } from "@/lib/server/prisma";
import { requireUser } from "@/lib/auth/session";
import {
  BookingTypeTag,
  EmptyState,
  SectionTitle,
} from "@/components/ui";
import { formatDay, formatMoney, formatTime } from "@/lib/format";
import { vendorLedger } from "@/lib/server/vendor-ledger";
import { KIND_LABELS, PERIOD_LABELS, parsePeriod, periodRange, type PeriodKey } from "@/lib/domain/ledger";

export const dynamic = "force-dynamic";

/**
 * The vendor earnings ledger (§P-06).
 *
 * Normal and emergency are reported separately, because the two are different
 * businesses to the vendor: emergency work pays more per hour and costs more
 * in disruption, and a single blended figure hides both facts. Every emergency
 * row carries the type tag for the same reason.
 *
 * The rows come from domain/ledger.ts, shared with the CSV download and the
 * printable statement, so all three always add up to the same total. Late
 * cancellation and missed-appointment fees the vendor was paid are rows too.
 */
export default async function EarningsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ period?: string }>;
}) {
  const [{ id }, { period: rawPeriod }] = await Promise.all([
    params,
    searchParams,
  ]);

  // Earnings are the vendor's own business and nobody else's.
  const viewer = await requireUser(`/provider/${id}/earnings`);
  if (viewer.role !== "ADMIN" && viewer.providerId !== id) redirect("/forbidden");

  const period: PeriodKey = parsePeriod(rawPeriod);
  const range = periodRange(period);

  const [provider, rows] = await Promise.all([
    prisma.provider.findUnique({
      where: { id },
      select: { id: true, name: true },
    }),
    vendorLedger(id, range.from, range.to),
  ]);

  if (!provider) notFound();

  const isOwner = viewer.providerId === id;
  const emergencyRows = rows.filter((row) => row.bookingType === "EMERGENCY");
  const normalRows = rows.filter((row) => row.bookingType !== "EMERGENCY");
  const sumNet = (entries: typeof rows) =>
    entries.reduce((total, row) => total + row.netMinor, 0);

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={`/provider/${provider.id}`}
          className="tap-44 text-sm text-ink-muted hover:text-ink"
        >
          ← Dashboard
        </Link>
        <h1 className="mt-2 font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">
          Earnings
        </h1>
        <p className="mt-3 text-[15px] text-ink-muted">
          {provider.name} · completed work and cancellation fees
        </p>
      </div>

      <nav className="inline-flex max-w-full flex-wrap gap-1 rounded-[1.75rem] bg-sunken p-1" aria-label="Period">
        {(Object.keys(PERIOD_LABELS) as PeriodKey[]).map((key) => (
          <Link
            key={key}
            href={`/provider/${provider.id}/earnings?period=${key}`}
            aria-current={period === key ? "page" : undefined}
            className={`inline-flex min-h-10 items-center whitespace-nowrap rounded-full px-3 text-sm font-semibold transition duration-[180ms] ease-glam sm:px-4 ${
              period === key
                ? "bg-cta text-on-cta"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            {PERIOD_LABELS[key]}
          </Link>
        ))}
      </nav>

      <Summary label="Total net" value={formatMoney(sumNet(rows))} count={rows.length} tone="hero" />

      <div className="grid gap-3 sm:grid-cols-2">
        <Summary
          label="Normal"
          value={formatMoney(sumNet(normalRows))}
          count={normalRows.length}
        />
        <Summary
          label="Emergency"
          value={formatMoney(sumNet(emergencyRows))}
          count={emergencyRows.length}
          tone="emergency"
        />
      </div>

      {isOwner ? (
        <div className="flex flex-wrap items-center gap-2">
          {/* A plain link: the browser downloads the file itself. */}
          <a
            href={`/api/provider/earnings/export?period=${period}`}
            download
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-sunken px-5 text-sm font-semibold text-ink transition duration-[180ms] ease-glam hover:bg-line active:scale-[0.98]"
          >
            <DownloadSimple size={16} weight="bold" aria-hidden />
            Download CSV
          </a>
          <Link
            href={`/provider/${provider.id}/earnings/statement?period=${period}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-sunken px-5 text-sm font-semibold text-ink transition duration-[180ms] ease-glam hover:bg-line active:scale-[0.98]"
          >
            <Printer size={16} weight="bold" aria-hidden />
            Statement (PDF)
          </Link>
          <span className="text-xs text-ink-muted">{range.label} · for your records or tax return</span>
        </div>
      ) : null}

      <section>
        <SectionTitle hint={`${rows.length} ${rows.length === 1 ? "entry" : "entries"}`}>Completed jobs</SectionTitle>

        {rows.length === 0 ? (
          <EmptyState
            icon={<Receipt size={24} weight="light" />}
            title="Nothing earned in this period"
            action={
              <Link
                href={`/provider/${provider.id}`}
                className="inline-flex min-h-12 items-center rounded-full bg-cta px-6 text-[15px] font-bold text-on-cta active:scale-[0.98]"
              >
                Back to requests
              </Link>
            }
          >
            A job appears here once you have marked it complete, and so does any late-cancellation or
            missed-appointment fee you&rsquo;re paid.
          </EmptyState>
        ) : (
          // The ledger is denser than the customer app is allowed to be; that
          // is deliberate, and it is the one place 13px is acceptable.
          <div className="overflow-x-auto rounded-glam-lg bg-sunken">
            <table className="w-full min-w-[800px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left">
                  <Th>Date</Th>
                  <Th>Ref</Th>
                  <Th>Services</Th>
                  <Th numeric>Gross</Th>
                  <Th numeric>Surge</Th>
                  <Th numeric>Fee</Th>
                  <Th numeric>Tip</Th>
                  <Th numeric>Net</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-line/70 last:border-0"
                  >
                    <Td>
                      <Link
                        href={`/bookings/${row.id}`}
                        className="font-semibold text-ink underline-offset-4 hover:underline"
                      >
                        {formatDay(row.at)} {formatTime(row.at)}
                      </Link>
                      {row.bookingType === "EMERGENCY" ? (
                        <span className="ml-2 align-middle">
                          <BookingTypeTag bookingType="EMERGENCY" size="sm" />
                        </span>
                      ) : null}
                    </Td>
                    <Td mono>{row.id.slice(-8)}</Td>
                    <Td>
                      <span className="text-ink-muted">
                        {row.kind === "JOB" ? row.services : `${KIND_LABELS[row.kind]} · ${row.services}`}
                      </span>
                    </Td>
                    <Td mono numeric>
                      {formatMoney(row.priceMinor)}
                    </Td>
                    <Td mono numeric emphasis={row.surgeMinor > 0}>
                      {row.surgeMinor > 0 ? formatMoney(row.surgeMinor) : "—"}
                    </Td>
                    <Td mono numeric>
                      −{formatMoney(row.commissionMinor + row.cardFeeMinor + row.bookingFeeMinor)}
                    </Td>
                    <Td mono numeric>
                      {row.tipMinor > 0 ? formatMoney(row.tipMinor) : "—"}
                    </Td>
                    <Td mono numeric strong>
                      {formatMoney(row.netMinor)}
                      {row.deductionMinor > 0 ? (
                        <span className="block text-[11px] font-normal text-ink-muted">
                          after −{formatMoney(row.deductionMinor)} dispute
                        </span>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Summary({
  label,
  value,
  count,
  tone,
}: {
  label: string;
  value: string;
  count: number;
  tone?: "emergency" | "hero";
}) {
  return (
    <div className={`rounded-glam-lg p-5 sm:p-6 ${tone === "hero" ? "on-dark bg-black ring-1 ring-line" : "bg-sunken"}`}>
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
        {label}
      </p>
      <p
        data-numeric
        className={`font-display font-extrabold leading-none tracking-[-0.04em] ${
          tone === "hero" ? "mt-4 text-5xl sm:text-7xl" : "mt-3 text-[2.25rem] sm:text-[2.5rem]"
        } ${tone === "emergency" ? "text-emergency-ink" : "text-ink"}`}
      >
        {value}
      </p>
      <p className={`text-xs text-ink-muted ${tone === "hero" ? "mt-3" : "mt-2"}`}>
        {count} {count === 1 ? "job" : "jobs"}
      </p>
    </div>
  );
}

function Th({
  children,
  numeric,
}: {
  children: React.ReactNode;
  numeric?: boolean;
}) {
  return (
    <th
      scope="col"
      className={`px-4 py-3 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-ink-muted ${
        numeric ? "text-right" : ""
      }`}
    >
      {children}
    </th>
  );
}

function Td({
  children,
  mono,
  numeric,
  strong,
  emphasis,
}: {
  children: React.ReactNode;
  mono?: boolean;
  numeric?: boolean;
  strong?: boolean;
  emphasis?: boolean;
}) {
  return (
    <td
      data-numeric={numeric ? "" : undefined}
      className={`px-4 py-3 align-top ${mono ? "font-mono" : ""} ${
        numeric ? "text-right" : ""
      } ${strong ? "font-bold text-ink" : ""} ${
        emphasis ? "font-semibold text-emergency-ink" : ""
      }`}
    >
      {children}
    </td>
  );
}
