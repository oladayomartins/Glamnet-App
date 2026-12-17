"use client";

import { Plus, X } from "@phosphor-icons/react";
import { MAX_SHIFTS_PER_DAY, nextShift, type Shift, type WorkingDay } from "@/lib/domain/working-week";

const timeClass =
  "min-h-11 rounded-glam-input border border-line bg-surface px-2.5 text-[15px] text-ink outline-none transition duration-[180ms] focus:border-accent-500";

/**
 * The working week, one row per day, each with its shifts. Used by the
 * onboarding wizard and the availability page so the two can't drift: a day
 * worked in two shifts is shown as two, and saved as two.
 */
export function WorkingWeekEditor({
  week,
  onChange,
  closedLabel = "Closed",
}: {
  week: WorkingDay[];
  onChange: (week: WorkingDay[]) => void;
  closedLabel?: string;
}) {
  const setDay = (dayOfWeek: number, patch: (day: WorkingDay) => WorkingDay) =>
    onChange(week.map((day) => (day.dayOfWeek === dayOfWeek ? patch(day) : day)));

  const setShift = (day: WorkingDay, at: number, patch: Partial<Shift>) =>
    setDay(day.dayOfWeek, (current) => ({
      ...current,
      shifts: current.shifts.map((shift, index) => (index === at ? { ...shift, ...patch } : shift)),
    }));

  return (
    <ul className="divide-y divide-line rounded-glam border border-line bg-surface">
      {week.map((day) => (
        <li key={day.dayOfWeek} className="flex flex-wrap items-start justify-between gap-3 px-3.5 py-3">
          <button
            type="button"
            role="switch"
            aria-checked={day.working}
            onClick={() => setDay(day.dayOfWeek, (current) => ({ ...current, working: !current.working }))}
            className="flex min-h-11 items-center gap-3 text-sm font-medium text-ink"
          >
            <span
              className={`relative h-7 w-12 rounded-full transition duration-[240ms] ease-glam ${day.working ? "bg-metal" : "bg-sunken ring-1 ring-line"}`}
            >
              <span
                className={`absolute top-1 h-5 w-5 rounded-full shadow-card transition-all duration-[240ms] ease-glam ${day.working ? "left-6 bg-obsidian" : "left-1 bg-ink-muted"}`}
              />
            </span>
            {day.label}
          </button>

          {day.working ? (
            <div className="space-y-2">
              {day.shifts.map((shift, at) => {
                const name = day.shifts.length > 1 ? `${day.label} shift ${at + 1}` : day.label;
                return (
                  <div key={at} className="flex items-center gap-2">
                    <label>
                      <span className="sr-only">{name} start</span>
                      <input
                        type="time"
                        step={900}
                        value={shift.start}
                        onChange={(event) => setShift(day, at, { start: event.target.value })}
                        className={timeClass}
                      />
                    </label>
                    <span aria-hidden className="text-ink-muted">
                      –
                    </span>
                    <label>
                      <span className="sr-only">{name} finish</span>
                      <input
                        type="time"
                        step={900}
                        value={shift.end}
                        onChange={(event) => setShift(day, at, { end: event.target.value })}
                        className={timeClass}
                      />
                    </label>
                    {day.shifts.length > 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setDay(day.dayOfWeek, (current) => ({
                            ...current,
                            shifts: current.shifts.filter((_, index) => index !== at),
                          }))
                        }
                        aria-label={`Remove ${name}`}
                        className="tap-44 inline-flex size-11 items-center justify-center rounded-full text-ink-muted transition hover:text-ink"
                      >
                        <X size={16} aria-hidden />
                      </button>
                    ) : (
                      <span aria-hidden className="size-11" />
                    )}
                  </div>
                );
              })}
              {day.shifts.length < MAX_SHIFTS_PER_DAY ? (
                <button
                  type="button"
                  onClick={() =>
                    setDay(day.dayOfWeek, (current) => ({ ...current, shifts: [...current.shifts, nextShift(current)] }))
                  }
                  className="tap-44 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent-700 hover:underline"
                >
                  <Plus size={14} aria-hidden /> Add a shift
                  <span className="sr-only"> on {day.label}</span>
                </button>
              ) : null}
            </div>
          ) : (
            <span className="flex min-h-11 items-center text-sm text-ink-muted">{closedLabel}</span>
          )}
        </li>
      ))}
    </ul>
  );
}
