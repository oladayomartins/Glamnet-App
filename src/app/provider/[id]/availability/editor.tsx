"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash } from "@phosphor-icons/react";
import { Button, Card, EmptyState, SectionTitle } from "@/components/ui";
import { formatDay, formatTime } from "@/lib/format";
import { WorkingWeekEditor } from "@/components/working-week-editor";
import { type WorkingDay, weekFromWindows, weekProblem, weekToWindows } from "@/lib/domain/working-week";

export interface WorkingWindow {
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
}

export interface BlockedPeriod {
  id: string;
  startAt: string;
  endAt: string;
  reason: string;
}

/**
 * Availability and blocked periods (§P-04).
 *
 * The week is the same editor as onboarding (WorkingWeekEditor): a day can
 * have several shifts, shown and saved as they are, and the week has to keep
 * at least one — a break is a blocked period, not an empty week.
 */
export function AvailabilityEditor({
  providerId,
  sector,
  city,
  windows,
  blocks,
}: {
  providerId: string;
  sector: string;
  city: string;
  windows: WorkingWindow[];
  blocks: BlockedPeriod[];
}) {
  const router = useRouter();

  const [week, setWeek] = useState<WorkingDay[]>(() => weekFromWindows(windows));
  const [savingHours, setSavingHours] = useState(false);
  const [hoursError, setHoursError] = useState<string | null>(null);
  const [hoursSaved, setHoursSaved] = useState(false);
  const problem = weekProblem(week);

  const change = (next: WorkingDay[]) => {
    setHoursSaved(false);
    setHoursError(null);
    setWeek(next);
  };

  const saveHours = async () => {
    if (problem) {
      setHoursError(problem);
      return;
    }
    setSavingHours(true);
    setHoursError(null);
    try {
      const response = await fetch(`/api/providers/${providerId}/working-hours`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ windows: weekToWindows(week) }),
      });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error?.message ?? "Could not save your hours.");
      }
      setHoursSaved(true);
      router.refresh();
    } catch (cause) {
      setHoursError(cause instanceof Error ? cause.message : "Could not save your hours.");
    } finally {
      setSavingHours(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* --- Weekly hours ---------------------------------------------- */}
      <section>
        <SectionTitle hint="Applies to times we offer from now on">
          Working hours
        </SectionTitle>

        {windows.length === 0 ? (
          <p role="note" className="mb-3 rounded-glam border-l-4 border-warning bg-sunken p-3 text-sm text-ink">
            You haven&rsquo;t saved any working hours, so customers can&rsquo;t book you. Here&rsquo;s a
            usual week to start from — change it to suit you and save.
          </p>
        ) : null}
        <WorkingWeekEditor week={week} onChange={change} closedLabel="Not working" />

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button onClick={saveHours} disabled={savingHours || problem !== null}>
            {savingHours ? "Saving…" : "Save hours"}
          </Button>
          {hoursSaved ? (
            <span className="text-sm text-normal-ink" role="status">
              Saved.
            </span>
          ) : null}
        </div>

        <p className="mt-3 text-xs text-ink-muted">
          Changing your hours only affects the times we offer customers from now
          on. Bookings already in your calendar stay exactly where they are.
        </p>

        {(hoursError ?? problem) ? (
          <p role="alert" className="mt-3 text-sm text-warning">
            {hoursError ?? problem}
          </p>
        ) : null}
      </section>

      {/* --- Blocked periods ------------------------------------------- */}
      <BlockedPeriods
        providerId={providerId}
        blocks={blocks}
        onChanged={() => router.refresh()}
      />

      {/* --- Sector coverage -------------------------------------------- */}
      <section>
        <SectionTitle>Sector coverage</SectionTitle>
        <Card className="p-4">
          <p className="text-[15px] text-ink">
            You cover <span className="font-semibold">{sector}</span> in {city}.
          </p>
          {/* Read-only, because it is: a vendor belongs to exactly one hub in
              this build, and their sector is set during vetting. Offering a
              picker that could not be honoured would be worse than saying so. */}
          <p className="mt-2 text-sm text-ink-muted">
            Coverage is set when your application is approved. To work a
            different sector, contact us — moving you would change which
            broadcasts you receive.
          </p>
        </Card>
      </section>
    </div>
  );
}

function BlockedPeriods({
  providerId,
  blocks,
  onChanged,
}: {
  providerId: string;
  blocks: BlockedPeriod[];
  onChanged: () => void;
}) {
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/providers/${providerId}/time-off`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          startAt: new Date(startAt).toISOString(),
          endAt: new Date(endAt).toISOString(),
          reason: reason.trim() || "Unavailable",
        }),
      });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error?.message ?? "Could not block that period.");
      }
      setStartAt("");
      setEndAt("");
      setReason("");
      onChanged();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not block that period.",
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (blockId: string) => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/providers/${providerId}/time-off`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ blockId }),
      });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error?.message ?? "Could not remove that.");
      }
      onChanged();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove that.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <SectionTitle hint={`${blocks.length} blocked`}>
        Blocked periods
      </SectionTitle>

      {blocks.length === 0 ? (
        <EmptyState icon={<Trash size={24} weight="light" />}>
          Nothing blocked out. Add a period below and we will not offer any of
          it to customers.
        </EmptyState>
      ) : (
        <Card className="divide-y divide-line">
          {blocks.map((block) => (
            <div
              key={block.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
            >
              <div>
                <p data-numeric className="text-[15px] text-ink">
                  {formatDay(block.startAt)} {formatTime(block.startAt)} –{" "}
                  {formatDay(block.endAt)} {formatTime(block.endAt)}
                </p>
                <p className="text-sm text-ink-muted">{block.reason}</p>
              </div>
              <button
                type="button"
                onClick={() => remove(block.id)}
                disabled={busy}
                aria-label={`Remove the block on ${formatDay(block.startAt)}`}
                className="tap-44 inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-ink-muted transition hover:text-ink disabled:opacity-50"
              >
                <Trash size={16} weight="light" aria-hidden />
                Remove
              </button>
            </div>
          ))}
        </Card>
      )}

      <Card className="mt-3 p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="text-sm font-medium text-ink">From</span>
            <input
              type="datetime-local"
              value={startAt}
              onChange={(event) => setStartAt(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-glam-input border border-line bg-surface px-3 text-[15px] text-ink outline-none focus:border-brand-400"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-ink">To</span>
            <input
              type="datetime-local"
              value={endAt}
              onChange={(event) => setEndAt(event.target.value)}
              className="mt-1 min-h-11 w-full rounded-glam-input border border-line bg-surface px-3 text-[15px] text-ink outline-none focus:border-brand-400"
            />
          </label>
          <label className="block">
            <span className="text-sm font-medium text-ink">Reason</span>
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Holiday"
              className="mt-1 min-h-11 w-full rounded-glam-input border border-line bg-surface px-3 text-[15px] text-ink outline-none focus:border-brand-400"
            />
          </label>
        </div>

        <Button
          onClick={add}
          disabled={busy || !startAt || !endAt}
          className="mt-3"
        >
          {busy ? "Saving…" : "Block this period"}
        </Button>

        {error ? (
          <p role="alert" className="mt-3 text-sm text-warning">
            {error}
          </p>
        ) : null}
      </Card>
    </section>
  );
}
