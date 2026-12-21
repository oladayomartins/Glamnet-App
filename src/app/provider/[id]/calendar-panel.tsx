"use client";

import { useEffect, useState } from "react";
import { ArrowClockwise } from "@phosphor-icons/react";
import { SectionTitle } from "@/components/ui";
import { toDateInputValue } from "@/lib/format";
import { ProviderCalendar, type CalendarPayload } from "./calendar";
import { requestVendorRefresh, useVendorRefresh } from "./vendor-events";

/** The calendar with its date and Day/Week controls. */
export function CalendarPanel({
  providerId,
  heading = "Your calendar",
  asPage = false,
}: {
  providerId: string;
  heading?: string;
  /** On the Calendar tab the heading is the page's own title. */
  asPage?: boolean;
}) {
  const [view, setView] = useState<"day" | "week">("day");
  const [date, setDate] = useState(() => toDateInputValue(new Date()));
  const [calendar, setCalendar] = useState<CalendarPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [reloadToken, setReloadToken] = useState(0);
  useVendorRefresh(() => setReloadToken((token) => token + 1));

  useEffect(() => {
    const controller = new AbortController();

    void (async () => {
      try {
        const response = await fetch(
          `/api/providers/${providerId}/calendar?view=${view}&date=${date}`,
          { cache: "no-store", signal: controller.signal },
        );
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload.error?.message ?? "Could not load the calendar.");
        }
        setCalendar(payload);
        setError(null);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Could not load the calendar.");
      }
    })();

    return () => controller.abort();
  }, [providerId, view, date, reloadToken]);

  return (
    <section id="calendar" className="scroll-mt-20">
      {asPage ? (
        <div className="mb-6">
          <h1 className="font-display text-[2.5rem] font-extrabold leading-[0.95] tracking-[-0.045em] text-ink sm:text-[3.5rem]">
            {heading}
          </h1>
          <p className="mt-3 text-[15px] text-ink-muted">
            Reserved time includes a 15-minute transition period
          </p>
        </div>
      ) : (
        <SectionTitle hint="Reserved time includes a 15-minute transition period">
          {heading}
        </SectionTitle>
      )}

      <div className="rounded-glam-lg bg-sunken p-4 sm:p-6">
        <div className="mb-5 flex items-end gap-2">
          <label className="block min-w-0 flex-1 sm:flex-none">
            <span className="pl-3 text-xs font-medium text-ink-muted sm:pl-4">Date</span>
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="mt-1 block min-h-11 w-full rounded-full bg-surface px-3 py-1.5 text-sm text-ink outline-none ring-1 ring-transparent transition duration-[180ms] ease-glam hover:ring-line focus:ring-ink sm:px-4 sm:font-semibold"
            />
          </label>

          <div
            className="inline-flex shrink-0 gap-1 rounded-full bg-surface p-1"
            role="group"
            aria-label="Calendar view"
          >
            {(["day", "week"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setView(option)}
                aria-pressed={view === option}
                className={`min-h-9 rounded-full px-4 text-sm font-semibold capitalize transition duration-[180ms] ease-glam ${
                  view === option
                    ? "bg-cta text-on-cta"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {option}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={requestVendorRefresh}
            aria-label="Refresh"
            title="Refresh"
            className="ml-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-ink transition duration-[180ms] hover:bg-line"
          >
            <ArrowClockwise size={18} aria-hidden />
          </button>
        </div>

        {error ? (
          <p role="alert" className="mb-4 rounded-glam-lg border-l-4 border-warning bg-surface p-4 text-sm text-ink">
            {error}
          </p>
        ) : null}

        {calendar ? (
          <ProviderCalendar
            calendar={calendar}
            availabilityHref={`/provider/${providerId}/availability`}
          />
        ) : (
          <p className="text-sm text-ink-muted">Loading calendar…</p>
        )}
      </div>
    </section>
  );
}
