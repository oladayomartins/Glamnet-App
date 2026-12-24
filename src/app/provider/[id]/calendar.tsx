"use client";

import Link from "next/link";
import { CalendarBlank, Lightning } from "@phosphor-icons/react/dist/ssr";
import { BookingTypeTag, EmptyState, LifecycleChip } from "@/components/ui";
import { formatDay, formatDuration, formatMoney, formatTime } from "@/lib/format";
import { addDays, ukWeekday } from "@/lib/domain/availability";
import { ukParts } from "@/lib/domain/uk-time";
import type { VendorPaymentState } from "@/lib/domain/booking-payment";

export interface CalendarEntry {
  id: string;
  /** HELD: a time kept for an unpaid checkout, not a booking yet. */
  payment: VendorPaymentState;
  bookingType: string;
  /** Lifecycle status, or the client's own step on the way to the vendor. */
  status: string;
  statusLabel: string | null;
  isHomeService: boolean;
  appointmentStartAt: string;
  appointmentEndAt: string;
  reservedUntilAt: string;
  serviceDurationMinutes: number;
  reservedDurationMinutes: number;
  customerName: string;
  sector: string;
  services: string[];
  earningsMinor: number;
}

export interface CalendarBlock {
  id: string;
  startAt: string;
  endAt: string;
  reason: string;
}

export interface CalendarPayload {
  view: "day" | "week";
  from: string;
  to: string;
  transitionBufferMinutes: number;
  workingWindows: { dayOfWeek: number; startMinute: number; endMinute: number }[];
  entries: CalendarEntry[];
  blocks: CalendarBlock[];
}

const MINUTES_PER_DAY = 24 * 60;

const HELD_LABEL = "Held, awaiting payment";

export function ProviderCalendar({
  calendar,
  availabilityHref,
}: {
  calendar: CalendarPayload;
  /** Where "Set your hours" goes from an empty day or week. */
  availabilityHref: string;
}) {
  return calendar.view === "day" ? (
    <DayView calendar={calendar} availabilityHref={availabilityHref} />
  ) : (
    <WeekView calendar={calendar} availabilityHref={availabilityHref} />
  );
}

/**
 * Day view. On a phone it is a plain agenda list: a proportional timeline
 * squeezed into a phone's height gives each hour about 22px, too thin to read
 * or tap. From tablet width up it is a proportional timeline.
 *
 * Each booking is drawn twice over — the solid block is the billable service,
 * the hatched tail is the 15-minute transition period. Both are part of the
 * calendar lock, so the vendor can see exactly why a following slot is not
 * offered to them.
 */
function DayView({
  calendar,
  availabilityHref,
}: {
  calendar: CalendarPayload;
  availabilityHref: string;
}) {
  // Working hours are UK wall-clock times, so the weekday is the UK one too,
  // whatever zone this browser is set to.
  const dayStart = new Date(calendar.from);
  const dayOfWeek = ukWeekday(dayStart);

  const shifts = calendar.workingWindows.filter(
    (window) => window.dayOfWeek === dayOfWeek,
  );

  // Frame the timeline to the working day, widened to cover any booking or
  // block that falls outside it.
  const bounds = shifts.reduce(
    (range, shift) => ({
      start: Math.min(range.start, shift.startMinute),
      end: Math.max(range.end, shift.endMinute),
    }),
    { start: 8 * 60, end: 20 * 60 },
  );

  for (const entry of calendar.entries) {
    bounds.start = Math.min(bounds.start, minutesInto(dayStart, entry.appointmentStartAt));
    bounds.end = Math.max(bounds.end, minutesInto(dayStart, entry.reservedUntilAt));
  }

  // Half an hour of headroom at each end keeps the first and last hour labels
  // clear of the frame edge instead of being clipped by it.
  const windowStart = Math.max(0, Math.floor(bounds.start / 60) * 60 - 30);
  const windowEnd = Math.min(MINUTES_PER_DAY, Math.ceil(bounds.end / 60) * 60 + 30);
  const span = Math.max(60, windowEnd - windowStart);

  const firstHour = Math.ceil(windowStart / 60) * 60;
  const hours = Array.from(
    { length: Math.floor((windowEnd - firstHour) / 60) + 1 },
    (_, index) => firstHour + index * 60,
  );

  const percent = (minute: number) => ((minute - windowStart) / span) * 100;

  return (
    <div>
      <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-display text-2xl font-extrabold tracking-[-0.03em] text-ink">
          {formatDay(dayStart)}
        </span>
        {shifts.length === 0 ? (
          <span className="rounded-full bg-surface px-3 py-1 text-xs font-medium text-ink-muted">
            Not a working day ·{" "}
            <Link
              href={availabilityHref}
              className="font-semibold text-ink underline underline-offset-4"
            >
              Set your hours
            </Link>
          </span>
        ) : (
          <span
            data-numeric
            className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-ink"
          >
            Working {formatClock(shifts[0].startMinute)}–
            {formatClock(shifts[0].endMinute)}
          </span>
        )}
      </p>

      <div className="md:hidden">
        <DayAgenda
          calendar={calendar}
          availabilityHref={availabilityHref}
          working={shifts.length > 0}
        />
      </div>

      <div className="hidden md:block">
      <div className="relative h-80 overflow-hidden rounded-glam-lg bg-surface">
        {/* Hour gridlines */}
        {hours.map((minute) => (
          <div
            key={minute}
            className="absolute inset-x-0 border-t border-line/60"
            style={{ top: `${percent(minute)}%` }}
          >
            <span
              data-numeric
              className="absolute -top-2 left-2 bg-surface px-1 text-[10px] font-medium text-ink-muted"
            >
              {formatClock(minute)}
            </span>
          </div>
        ))}

        {/* Working windows */}
        {shifts.map((shift, index) => (
          <div
            key={index}
            className="absolute left-14 right-3 rounded-glam-sm bg-sunken/80"
            style={{
              top: `${percent(shift.startMinute)}%`,
              height: `${(shift.endMinute - shift.startMinute) / span * 100}%`,
            }}
          />
        ))}

        {/* Blocked periods — neutral hatch, never the rose one. */}
        {calendar.blocks.map((block) => (
          <div
            key={block.id}
            title={block.reason}
            className="hatch-blocked absolute left-14 right-3 overflow-hidden rounded-glam-sm border border-line"
            style={{
              top: `${percent(minutesInto(dayStart, block.startAt))}%`,
              height: `${spanPercent(dayStart, block.startAt, block.endAt, span)}%`,
            }}
          >
            <span className="block truncate bg-surface/80 px-1.5 text-[10px] text-ink-muted">
              Unavailable — {block.reason.toLowerCase()}
            </span>
          </div>
        ))}

        {/* Bookings, with the transition buffer drawn as a separate tail */}
        {calendar.entries.map((entry) => {
          const isEmergency = entry.bookingType === "EMERGENCY";
          if (entry.payment === "HELD") {
            return (
              <div
                key={entry.id}
                className="absolute left-14 right-3 overflow-hidden rounded-glam-sm border border-dashed border-ink-muted/50 bg-sunken px-2 py-0.5 text-[11px] leading-tight text-ink-muted"
                style={{
                  top: `${percent(minutesInto(dayStart, entry.appointmentStartAt))}%`,
                  height: `${spanPercent(dayStart, entry.appointmentStartAt, entry.reservedUntilAt, span)}%`,
                }}
              >
                <span className="block truncate">
                  {HELD_LABEL} · <span data-numeric>{formatTime(entry.appointmentStartAt)}</span>
                </span>
              </div>
            );
          }
          return (
            <div key={entry.id}>
              {/* The service block: a tint with a 3px left border, not a
                  solid fill. A solid fill would win the screen from the
                  hatched tail, and the tail is the part that explains why the
                  next slot is not on offer. */}
              <Link
                href={`/bookings/${entry.id}`}
                className={`absolute left-14 right-3 overflow-hidden rounded-glam-sm border-l-[3px] px-2 py-0.5 text-[11px] leading-tight transition duration-[180ms] hover:brightness-[0.98] ${
                  isEmergency
                    ? "border-l-emergency bg-emergency-soft text-emergency-ink"
                    : "border-l-ink bg-cta text-on-cta"
                }`}
                style={{
                  top: `${percent(minutesInto(dayStart, entry.appointmentStartAt))}%`,
                  height: `${spanPercent(dayStart, entry.appointmentStartAt, entry.appointmentEndAt, span)}%`,
                }}
              >
                <span className="flex items-center gap-1 truncate font-semibold">
                  {isEmergency ? (
                    <>
                      <Lightning size={11} weight="fill" aria-hidden />
                      EMERGENCY · {formatTime(entry.appointmentStartAt)}
                    </>
                  ) : (
                    <>
                      {entry.customerName} ·{" "}
                      <span data-numeric>
                        {formatTime(entry.appointmentStartAt)}
                      </span>
                    </>
                  )}
                </span>
                <span className="block truncate opacity-80">
                  {entry.payment === "PROBLEM" ? "Payment problem · " : ""}
                  {entry.sector}
                </span>
              </Link>

              {/* Hatched, not a flat tint: the hatch is the visual signature
                  of the availability engine and must stay legible. It is
                  labelled, because an unlabelled stripe is decoration. [§09] */}
              <div
                className={`absolute left-14 right-3 overflow-hidden rounded-b-glam-sm border-b border-l-[3px] border-r ${
                  isEmergency
                    ? "border-emergency/50 border-l-emergency hatch-transition-emergency"
                    : "border-ink/30 border-l-ink hatch-transition"
                }`}
                style={{
                  top: `${percent(minutesInto(dayStart, entry.appointmentEndAt))}%`,
                  height: `${spanPercent(dayStart, entry.appointmentEndAt, entry.reservedUntilAt, span)}%`,
                }}
              >
                <span
                  data-numeric
                  className="block truncate bg-surface/85 px-1.5 text-[10px] font-medium text-ink-muted"
                >
                  {formatTime(entry.appointmentEndAt)}–
                  {formatTime(entry.reservedUntilAt)} transition · locked
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <Legend bufferMinutes={calendar.transitionBufferMinutes} />
      <EntryList entries={calendar.entries} availabilityHref={availabilityHref} />
      </div>
    </div>
  );
}

/**
 * The phone day view: bookings and blocked periods in time order, one tall
 * row each ("10:00 · Braids, Sarah"), every booking a full-width tap target.
 */
function DayAgenda({
  calendar,
  availabilityHref,
  working,
}: {
  calendar: CalendarPayload;
  availabilityHref: string;
  working: boolean;
}) {
  const rows = [
    ...calendar.entries.map((entry) => ({
      kind: "entry" as const,
      startAt: entry.appointmentStartAt,
      entry,
    })),
    ...calendar.blocks.map((block) => ({
      kind: "block" as const,
      startAt: block.startAt,
      block,
    })),
  ].sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={<CalendarBlank size={24} weight="light" />}
        action={
          <Link
            href={availabilityHref}
            className="inline-flex min-h-11 items-center rounded-full bg-sunken px-5 text-sm font-semibold text-ink transition duration-[180ms] ease-glam hover:bg-line active:scale-[0.98]"
          >
            {working ? "Edit your hours" : "Set your hours"}
          </Link>
        }
      >
        {working
          ? "Nothing booked yet. Requests can land anywhere in your working hours."
          : "No bookings, and you're not working this day."}
      </EmptyState>
    );
  }

  return (
    <ol className="space-y-3">
      {rows.map((row) =>
        row.kind === "entry" ? (
          <li key={row.entry.id} className="flex gap-3">
            <span
              data-numeric
              className="w-12 shrink-0 pt-3.5 text-[13px] font-bold text-ink"
            >
              {formatTime(row.entry.appointmentStartAt)}
            </span>
            {row.entry.payment === "HELD" ? (
              <HeldTime entry={row.entry} />
            ) : (
            <Link
              href={`/bookings/${row.entry.id}`}
              className={`min-h-11 min-w-0 flex-1 rounded-glam-lg border-l-4 px-4 py-3 transition duration-[180ms] ease-glam hover:brightness-[0.98] active:scale-[0.99] ${
                row.entry.bookingType === "EMERGENCY"
                  ? "border-l-emergency bg-emergency-soft"
                  : "border-l-ink bg-surface"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="truncate text-[15px] font-bold text-ink">
                  {row.entry.services.join(" + ") || "Booking"}, {row.entry.customerName}
                </span>
                {row.entry.bookingType === "EMERGENCY" ? (
                  <span className="flex shrink-0 items-center gap-0.5 text-xs font-bold text-emergency-ink">
                    <Lightning size={11} weight="fill" aria-hidden />
                    Emergency
                  </span>
                ) : null}
              </span>
              <span data-numeric className="mt-0.5 block text-[13px] text-ink-muted">
                {formatTime(row.entry.appointmentStartAt)}–
                {formatTime(row.entry.appointmentEndAt)} · {row.entry.sector} ·{" "}
                {row.entry.payment === "PROBLEM" ? (
                  <span className="font-semibold text-warning">Payment problem</span>
                ) : (
                  formatMoney(row.entry.earningsMinor)
                )}
              </span>
              <span className="block text-[13px] text-ink">
                {row.entry.isHomeService ? "Home service: you go to them" : "Client comes to you"}
                {row.entry.statusLabel ? <span className="font-semibold"> · {row.entry.statusLabel}</span> : null}
              </span>
              <span data-numeric className="block text-xs text-ink-muted">
                +{calendar.transitionBufferMinutes} min transition, held until{" "}
                {formatTime(row.entry.reservedUntilAt)}
              </span>
            </Link>
            )}
          </li>
        ) : (
          <li key={row.block.id} className="flex gap-3">
            <span
              data-numeric
              className="w-12 shrink-0 pt-3.5 text-[13px] font-bold text-ink"
            >
              {formatTime(row.block.startAt)}
            </span>
            <div className="hatch-blocked min-w-0 flex-1 rounded-glam-lg border border-line px-4 py-3">
              <span className="block bg-surface/85 text-[15px] font-semibold text-ink-muted">
                Blocked · {row.block.reason}
              </span>
              <span data-numeric className="block bg-surface/85 text-[13px] text-ink-muted">
                {formatTime(row.block.startAt)}–{formatTime(row.block.endAt)}
              </span>
            </div>
          </li>
        ),
      )}
    </ol>
  );
}

/** Week view: seven day columns, each listing that day's commitments. */
function WeekView({
  calendar,
  availabilityHref,
}: {
  calendar: CalendarPayload;
  availabilityHref: string;
}) {
  const weekStart = new Date(calendar.from);

  const days = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(weekStart, index);
    const nextDay = addDays(day, 1);

    return {
      date: day,
      isWorking: calendar.workingWindows.some(
        (window) => window.dayOfWeek === ukWeekday(day),
      ),
      entries: calendar.entries.filter((entry) => {
        const startAt = new Date(entry.appointmentStartAt);
        return startAt >= day && startAt < nextDay;
      }),
      // Any overlap, not just the start: a Monday–Friday holiday belongs on
      // every one of those days, and a block that began last week still
      // covers this one.
      blocks: calendar.blocks.filter(
        (block) => new Date(block.startAt) < nextDay && new Date(block.endAt) > day,
      ),
    };
  });

  return (
    <div>
      <div className="grid gap-2 sm:grid-cols-7">
        {days.map((day) => (
          <div
            key={day.date.toISOString()}
            className={`min-h-32 rounded-glam-lg border p-3 sm:p-2.5 ${
              day.isWorking ? "border-transparent bg-surface" : "border-dashed border-line bg-transparent"
            }`}
          >
            <p className="font-display text-sm font-extrabold tracking-[-0.01em] text-ink">
              {day.date.toLocaleDateString("en-GB", {
                weekday: "short",
                day: "numeric",
                timeZone: "Europe/London",
              })}
            </p>
            {!day.isWorking ? (
              <p className="mt-1 text-[10px] text-ink-muted">Not working</p>
            ) : null}

            <div className="mt-2 space-y-1.5">
              {day.entries.map((entry) => entry.payment === "HELD" ? (
                <p
                  key={entry.id}
                  className="rounded-glam-sm border border-dashed border-ink-muted/50 bg-sunken px-2 py-1.5 text-[11px] text-ink-muted"
                >
                  <span className="block font-semibold" data-numeric>
                    {formatTime(entry.appointmentStartAt)}–{formatTime(entry.reservedUntilAt)}
                  </span>
                  {HELD_LABEL}
                </p>
              ) : (
                <Link
                  key={entry.id}
                  href={`/bookings/${entry.id}`}
                  className={`block rounded-glam-sm border-l-[3px] px-2 py-1.5 text-[11px] font-semibold transition duration-[180ms] ease-glam hover:brightness-[0.98] ${
                    entry.bookingType === "EMERGENCY"
                      ? "border-l-emergency bg-emergency-soft text-emergency-ink"
                      : "border-l-ink bg-cta text-on-cta"
                  }`}
                >
                  <span className="flex items-center gap-0.5" data-numeric>
                    {entry.bookingType === "EMERGENCY" ? (
                      <Lightning size={10} weight="fill" aria-hidden />
                    ) : null}
                    {formatTime(entry.appointmentStartAt)}–
                    {formatTime(entry.appointmentEndAt)}
                  </span>
                  {/* The transition is written out rather than drawn: at week
                      scale a 15-minute hatch would be a single pixel. */}
                  <span
                    data-numeric
                    className="mt-0.5 block font-normal opacity-75"
                  >
                    +{calendar.transitionBufferMinutes}m to{" "}
                    {formatTime(entry.reservedUntilAt)}
                  </span>
                  {entry.payment === "PROBLEM" ? <span className="block">Payment problem</span> : null}
                </Link>
              ))}
              {day.blocks.map((block) => (
                <p
                  key={block.id}
                  className="hatch-blocked rounded-glam-sm border border-line px-1.5 py-1 text-[10px] text-ink-muted"
                >
                  <span className="bg-surface/85">
                    Unavailable — {block.reason.toLowerCase()}
                  </span>
                </p>
              ))}
            </div>
          </div>
        ))}
      </div>

      <Legend bufferMinutes={calendar.transitionBufferMinutes} />
      <EntryList entries={calendar.entries} availabilityHref={availabilityHref} />
    </div>
  );
}

function Legend({ bufferMinutes }: { bufferMinutes: number }) {
  return (
    <p className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-ink-muted">
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="h-2.5 w-4 rounded-[3px] border-l-[3px] border-l-ink bg-cta"
        />{" "}
        Normal
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="h-2.5 w-4 rounded-[3px] border-l-[3px] border-l-emergency bg-emergency-soft"
        />{" "}
        Emergency
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="hatch-blocked h-2.5 w-4 rounded-[3px] ring-1 ring-line"
        />{" "}
        Blocked
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="h-2.5 w-4 rounded-[3px] border border-dashed border-ink-muted/50 bg-sunken"
        />{" "}
        {HELD_LABEL}
      </span>
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className="hatch-transition h-2.5 w-2.5 rounded opacity-75 ring-1 ring-ink/30"
        />{" "}
        {bufferMinutes}-minute transition period
      </span>
    </p>
  );
}

/** A time kept while someone pays: no client, no earnings, nothing to open. */
function HeldTime({ entry, withDay = false }: { entry: CalendarEntry; withDay?: boolean }) {
  return (
    <div className="min-w-0 flex-1 rounded-glam-lg border border-dashed border-ink-muted/50 bg-sunken px-4 py-3">
      <span className="block text-[15px] font-semibold text-ink-muted">{HELD_LABEL}</span>
      <span data-numeric className="block text-[13px] text-ink-muted">
        {withDay ? `${formatDay(entry.appointmentStartAt)} ` : ""}
        {formatTime(entry.appointmentStartAt)}–{formatTime(entry.reservedUntilAt)} · freed if they don&rsquo;t
        finish within 30 minutes
      </span>
    </div>
  );
}

function EntryList({
  entries,
  availabilityHref,
}: {
  entries: CalendarEntry[];
  availabilityHref: string;
}) {
  if (entries.length === 0) {
    return (
      <div className="mt-5">
        <EmptyState
          icon={<CalendarBlank size={24} weight="light" />}
          action={
            <Link
              href={availabilityHref}
              className="inline-flex min-h-11 items-center rounded-full bg-sunken px-5 text-sm font-semibold text-ink transition duration-[180ms] ease-glam hover:bg-line active:scale-[0.98]"
            >
              Check your hours
            </Link>
          }
        >
          No bookings in this period. Requests are only sent for times inside
          your working hours.
        </EmptyState>
      </div>
    );
  }

  return (
    <ul className="mt-5 space-y-3">
      {entries.map((entry) => (
        <li key={entry.id}>
          {entry.payment === "HELD" ? (
            <HeldTime entry={entry} withDay />
          ) : (
          <Link
            href={`/bookings/${entry.id}`}
            className="flex items-center gap-4 rounded-glam-lg bg-surface p-4 ring-1 ring-transparent transition duration-[180ms] ease-glam hover:ring-ink sm:p-5"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span data-numeric className="font-display text-[17px] font-bold tracking-[-0.01em] text-ink">
                  {formatDay(entry.appointmentStartAt)}{" "}
                  {formatTime(entry.appointmentStartAt)}–
                  {formatTime(entry.appointmentEndAt)}
                </span>
                <BookingTypeTag bookingType={entry.bookingType} size="sm" />
                <LifecycleChip status={entry.status} label={entry.statusLabel ?? undefined} />
                {entry.isHomeService ? <span className="text-xs font-semibold text-ink">Home service</span> : null}
              </div>
              <p className="mt-1.5 text-sm text-ink">
                {entry.customerName} · {entry.services.join(" + ")} ·{" "}
                {entry.sector}
              </p>
              <p className="text-xs text-ink-muted">
                Calendar held until {formatTime(entry.reservedUntilAt)} (
                {formatDuration(entry.reservedDurationMinutes)} incl. transition)
              </p>
            </div>
            <span data-numeric className="shrink-0 font-display text-xl font-extrabold tracking-[-0.02em] text-ink">
              {entry.payment === "PROBLEM" ? (
                <span className="text-sm font-semibold tracking-normal text-warning">Payment problem</span>
              ) : (
                formatMoney(entry.earningsMinor)
              )}
            </span>
            <span
              aria-hidden
              className="hidden size-9 shrink-0 items-center justify-center rounded-full bg-sunken text-ink sm:flex"
            >
              →
            </span>
          </Link>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Minutes from local midnight of `dayStart` to `iso`. */
function minutesInto(dayStart: Date, iso: string): number {
  // UK clock minutes, not elapsed minutes: on a clocks-change day 09:00 is
  // 480 or 600 real minutes after midnight, but working hours say 540.
  const at = new Date(iso);
  const clock = ukParts(at);
  const days = Math.round((Date.UTC(clock.year, clock.month - 1, clock.day) - ukDayUtc(dayStart)) / 86_400_000);
  return days * 24 * 60 + clock.hour * 60 + clock.minute;
}

/** The UK calendar day of `at`, as a UTC midnight, for whole-day arithmetic. */
function ukDayUtc(at: Date): number {
  const day = ukParts(at);
  return Date.UTC(day.year, day.month - 1, day.day);
}

/** Height of `[fromIso, toIso)` as a percentage of a `span`-minute timeline. */
function spanPercent(
  dayStart: Date,
  fromIso: string,
  toIso: string,
  span: number,
): number {
  const minutes = minutesInto(dayStart, toIso) - minutesInto(dayStart, fromIso);
  return Math.max(1.6, (minutes / span) * 100);
}

/** 540 -> "09:00". */
function formatClock(minute: number): string {
  const hours = Math.floor(minute / 60) % 24;
  return `${String(hours).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}
