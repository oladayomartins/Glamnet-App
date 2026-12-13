"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card } from "@/components/ui";
import { formatMoney } from "@/lib/domain/pricing";
import { decideCommission, settle, trustFeeFor } from "@/lib/domain/settlement";
import {
  COMMISSION_CHANGE_NOTICE_DAYS,
  costsVendorsMore,
  earliestVendorRiseAt,
  feeRatesProblem,
  type FeeRates,
} from "@/lib/domain/fee-rates";

const ukDay = (value: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" }).format(value);

const INPUT =
  "mt-1 min-h-11 w-full rounded-glam-sm border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand-400";

type Field = {
  key: keyof FeeRates;
  label: string;
  hint: string;
  unit: "%" | "£";
};

const GROUPS: { title: string; fields: Field[] }[] = [
  {
    title: "Commission (taken from the vendor's service price)",
    fields: [
      {
        key: "discoveryCommissionBps",
        label: "New client from the marketplace",
        hint: "A client's first booking with a vendor found through the directory or an emergency request. 0% during the launch offer; the terms allow at most 20%, and only after giving vendors 30 days' written notice.",
        unit: "%",
      },
      {
        key: "repeatCommissionBps",
        label: "Vendor's own link and repeat clients",
        hint: "Bookings through the vendor's /pro link, and every booking after a client's first. Raising it needs 30 days' written notice to vendors.",
        unit: "%",
      },
    ],
  },
  {
    title: "Service fees",
    fields: [
      {
        key: "cardFeeBps",
        label: "Payment processing allocation",
        hint: "Taken from the vendor's payout on every booking (not from the client booking fee). 2% in the terms.",
        unit: "%",
      },
      {
        key: "cardFeeFixedMinor",
        label: "Payment processing — fixed per booking",
        hint: "Added to the percentage once per booking, e.g. £0.25 for 2% + 25p. Taken from the vendor's payout; raising it needs 30 days' written notice to vendors.",
        unit: "£",
      },
      {
        key: "trustFeeMinor",
        label: "Client booking fee — marketplace",
        hint: "Added to the client's bill on marketplace and emergency bookings. Kept by GLAMNET.",
        unit: "£",
      },
      {
        key: "directTrustFeeMinor",
        label: "Client booking fee — vendor's own link",
        hint: "Added to the client's bill when they book through a vendor's own link.",
        unit: "£",
      },
      {
        key: "travelFeeMinor",
        label: "Home-visit travel fee",
        hint: "Added when the vendor travels to the client. Paid to the vendor in full. Applies to every area.",
        unit: "£",
      },
    ],
  },
  {
    title: "Cancellation fees (at most 50%, per the terms)",
    fields: [
      {
        key: "lateCancellationFeeBps",
        label: "Late cancellation",
        hint: "Client cancels inside the free-cancellation window. A share of the service price.",
        unit: "%",
      },
      {
        key: "noShowFeeBps",
        label: "Missed appointment",
        hint: "Client doesn't turn up. A share of the whole booking: services and, for a home visit, travel.",
        unit: "%",
      },
    ],
  },
];

const toInput = (key: keyof FeeRates, value: number) => (key.endsWith("Bps") ? String(value / 100) : (value / 100).toFixed(2));
const fromInput = (raw: string) => Math.round(Number(raw) * 100);

/**
 * Every commission and fee rate, editable by an admin. Publishing adds a new
 * set of rates for bookings made from then on; bookings already made keep
 * theirs. A worked example under the form shows what the change does to a
 * £100 booking before anything is published.
 */
export function FeeRatesForm({ current, locked = false }: { current: FeeRates; /** A change is scheduled. */ locked?: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<keyof FeeRates, string>>(
    () => Object.fromEntries(Object.entries(current).map(([key, value]) => [key, toInput(key as keyof FeeRates, value)])) as Record<keyof FeeRates, string>,
  );
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<{ kind: "idle" | "saving" | "saved" } | { kind: "error"; message: string }>({ kind: "idle" });

  const rates = useMemo(
    () => Object.fromEntries(Object.entries(values).map(([key, raw]) => [key, fromInput(raw)])) as unknown as FeeRates,
    [values],
  );
  const problem = Object.values(values).some((raw) => raw.trim() === "" || !Number.isFinite(Number(raw)))
    ? "Fill in every rate."
    : feeRatesProblem(rates);
  const changed = (Object.keys(current) as (keyof FeeRates)[]).some((key) => rates[key] !== current[key]);
  // Policy §4.2: vendors get 30 days' written notice of anything that costs them more.
  const rise = !problem && costsVendorsMore(current, rates);

  // A £100 service through each route, priced with the rates as typed.
  const example = useMemo(() => {
    if (problem) return null;
    const run = (source: "DIRECT_LINK" | "MARKETPLACE") => {
      const trust = trustFeeFor(source, rates);
      const result = settle({
        totalMinor: 10_000 + trust,
        commissionableMinor: 10_000,
        trustFeeMinor: trust,
        tipMinor: 0,
        commission: decideCommission({ source, hasPriorBooking: false }, rates),
      });
      return { clientPays: 10_000 + trust, vendorGets: result.providerPayoutMinor, glamnetKeeps: result.platformRetainedMinor };
    };
    return { marketplace: run("MARKETPLACE"), direct: run("DIRECT_LINK") };
  }, [problem, rates]);

  const save = async () => {
    if (problem) return;
    const question = rise
      ? `This raises what vendors pay, so it is scheduled for ${ukDay(earliestVendorRiseAt(new Date()))} and every vendor is emailed notice now. Continue?`
      : "Publish these rates? They apply to bookings made from now on. Bookings already made keep their rates.";
    if (!window.confirm(question)) return;
    setStatus({ kind: "saving" });
    try {
      const response = await fetch("/api/admin/fee-config", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...rates, note }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error?.issues?.[0]?.message ?? payload.error?.message ?? "Could not publish the rates.");
      }
      setStatus({ kind: "saved" });
      setNote("");
      router.refresh();
    } catch (cause) {
      setStatus({ kind: "error", message: cause instanceof Error ? cause.message : "Could not publish the rates." });
    }
  };

  return (
    <Card className="space-y-6 p-4">
      {GROUPS.map((group) => (
        <fieldset key={group.title}>
          <legend className="text-sm font-semibold text-ink">{group.title}</legend>
          <div className="mt-2 grid gap-4 sm:grid-cols-2">
            {group.fields.map((field) => {
              const edited = rates[field.key] !== current[field.key];
              return (
                <label key={field.key} className="block">
                  <span className="text-sm font-medium text-ink">
                    {field.label} ({field.unit})
                    {edited ? <span className="ml-2 text-xs font-semibold text-accent-700">changed</span> : null}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step={field.unit === "%" ? 0.5 : 0.05}
                    value={values[field.key]}
                    onChange={(event) => {
                      setStatus({ kind: "idle" });
                      setValues((current) => ({ ...current, [field.key]: event.target.value }));
                    }}
                    className={INPUT}
                  />
                  <span className="mt-1 block text-xs text-ink-muted">{field.hint}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}

      {example ? (
        <div className="rounded-glam-sm bg-sunken p-3 text-sm">
          <p className="font-semibold text-ink">On a £100 service, with these rates</p>
          <dl className="mt-2 grid gap-3 sm:grid-cols-2">
            {(
              [
                ["New client from the marketplace", example.marketplace],
                ["Vendor's own link / repeat client", example.direct],
              ] as const
            ).map(([label, row]) => (
              <div key={label}>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{label}</dt>
                <dd className="mt-1 space-y-0.5 tabular-nums text-ink">
                  <span className="block">Client pays {formatMoney(row.clientPays)}</span>
                  <span className="block">Vendor gets {formatMoney(row.vendorGets)}</span>
                  <span className="block">GLAMNET keeps {formatMoney(row.glamnetKeeps)}</span>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}

      <label className="block max-w-lg">
        <span className="text-sm font-medium text-ink">Note</span>
        <input
          value={note}
          maxLength={300}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Why the rates changed (kept in the audit log)"
          className={INPUT}
        />
      </label>

      {rise ? (
        <p className="rounded-glam-sm border-l-4 border-warning bg-sunken p-3 text-sm text-ink">
          This raises what vendors pay. Our terms promise {COMMISSION_CHANGE_NOTICE_DAYS} days&rsquo; written notice, so
          it will start on {ukDay(earliestVendorRiseAt(new Date()))} and every vendor will be emailed when you publish.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={locked || status.kind === "saving" || Boolean(problem) || !changed}>
          {status.kind === "saving" ? "Publishing…" : rise ? "Schedule and notify vendors" : "Publish rates"}
        </Button>
        {problem ? (
          <span className="text-sm text-warning" role="alert">
            {problem}
          </span>
        ) : status.kind === "saved" ? (
          <span className="text-sm text-normal-ink" role="status">
            Published.
          </span>
        ) : status.kind === "error" ? (
          <span className="text-sm text-warning" role="alert">
            {status.message}
          </span>
        ) : locked ? (
          <span className="text-sm text-ink-muted">Cancel the scheduled change to publish other rates.</span>
        ) : !changed ? (
          <span className="text-sm text-ink-muted">Change a rate to publish.</span>
        ) : null}
      </div>
    </Card>
  );
}

/** The change waiting out its notice period, with a way to call it off. */
export function ScheduledFeeChange({ startsOn, summary, notified }: { startsOn: string; summary: string; notified: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancel = async () => {
    if (!window.confirm("Cancel this scheduled change? Vendors will be emailed that it is off.")) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/fee-config", { method: "DELETE" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error?.message ?? "Could not cancel it.");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not cancel it.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="mb-3 border-warning/60 p-4">
      <p className="text-sm font-semibold text-ink">Scheduled for {ukDay(new Date(startsOn))}</p>
      <p className="mt-1 text-sm text-ink">{summary}</p>
      <p className="mt-1 text-xs text-ink-muted">
        {notified ? "Vendors have been emailed notice." : "The notice email didn't go out — check email is set up and tell vendors directly."}{" "}
        Bookings made before that date keep today&rsquo;s rates.
      </p>
      <div className="mt-3 flex items-center gap-3">
        <Button variant="secondary" onClick={cancel} disabled={busy}>
          {busy ? "Cancelling…" : "Cancel this change"}
        </Button>
        {error ? (
          <span role="alert" className="text-sm text-warning">
            {error}
          </span>
        ) : null}
      </div>
    </Card>
  );
}
