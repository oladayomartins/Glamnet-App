import { WEEKDAY_NAMES } from "./opening-hours";
import type { WorkingWindow } from "./availability";

/**
 * The working week a vendor sets, in onboarding and on their availability
 * page.
 *
 * Onboarding has this step because without it a vendor finishes the wizard,
 * gets an approved storefront, and is **unbookable**: their opening hours read
 * "Closed" every day and the availability engine offers nobody a slot.
 *
 * A day can have more than one shift (a vendor who works mornings and
 * evenings), because the engine and the storefront already handle that. The
 * editors used to show such a day as one span from first start to last
 * finish, so saving it quietly offered the break to customers.
 */

export interface Shift {
  /** "09:00" */
  start: string;
  /** "18:00" */
  end: string;
}

export interface WorkingDay {
  dayOfWeek: number;
  label: string;
  working: boolean;
  /** Earliest first. Kept while the day is switched off, so turning it back on restores it. */
  shifts: Shift[];
}

/** Enough for a split day with room to spare, and within the API's 21-window cap. */
export const MAX_SHIFTS_PER_DAY = 3;

/** Monday first, the way a UK vendor reads their own week. */
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const DEFAULT_START = "09:00";
const DEFAULT_END = "18:00";

/**
 * Monday to Saturday, 9 to 6 — pre-ticked.
 *
 * Pre-filling is the whole point of putting this in the wizard: a vendor who
 * works ordinary hours taps Continue, and one who does not changes the two or
 * three days that differ. An empty week would be the same dead end as having
 * no step at all, just moved one screen earlier.
 *
 * Sunday is the one day left off, as the day most independent vendors do not
 * work. Being wrong there costs a vendor one tap; being wrong the other way
 * advertises hours they do not keep.
 */
export function defaultWorkingWeek(): WorkingDay[] {
  return WEEK_ORDER.map((dayOfWeek) => ({
    dayOfWeek,
    label: WEEKDAY_NAMES[dayOfWeek],
    working: dayOfWeek !== 0,
    shifts: [{ start: DEFAULT_START, end: DEFAULT_END }],
  }));
}

/** Rebuild the editable week from whatever is already saved, every shift kept. */
export function weekFromWindows(windows: readonly WorkingWindow[]): WorkingDay[] {
  if (windows.length === 0) return defaultWorkingWeek();

  return WEEK_ORDER.map((dayOfWeek) => {
    const forDay = windows
      .filter((window) => window.dayOfWeek === dayOfWeek)
      .sort((a, b) => a.startMinute - b.startMinute);
    return {
      dayOfWeek,
      label: WEEKDAY_NAMES[dayOfWeek],
      working: forDay.length > 0,
      shifts:
        forDay.length > 0
          ? forDay.map((window) => ({ start: toClock(window.startMinute), end: toClock(window.endMinute) }))
          : [{ start: DEFAULT_START, end: DEFAULT_END }],
    };
  });
}

/** What the API is sent: every shift of the days actually worked. */
export function weekToWindows(week: readonly WorkingDay[]): WorkingWindow[] {
  return week
    .filter((day) => day.working)
    .flatMap((day) =>
      day.shifts.map((shift) => ({
        dayOfWeek: day.dayOfWeek,
        startMinute: toMinutes(shift.start),
        endMinute: toMinutes(shift.end),
      })),
    );
}

/** A shift added to a day: an hour after its last one ends, when there's room. */
export function nextShift(day: WorkingDay): Shift {
  const last = day.shifts[day.shifts.length - 1];
  if (!last) return { start: DEFAULT_START, end: DEFAULT_END };
  const lastEnd = toMinutes(last.end);
  // An hour's break where the day allows it; never starting inside the last shift.
  const from = Math.max(lastEnd, Math.min(lastEnd + 60, 1_380));
  return { start: toClock(from), end: toClock(Math.min(from + 180, 1_439)) };
}

/**
 * Why this week cannot be saved, in the vendor's words. Null when it can.
 *
 * Checked in the browser so the editors can say what to change before the
 * vendor taps, and again by the API (windowsProblem) so nothing else can
 * save a week the editors would refuse.
 */
export function weekProblem(week: readonly WorkingDay[]): string | null {
  return windowsProblem(weekToWindows(week));
}

/**
 * The same rules on the saved shape:
 *
 * - **At least one shift.** A listed vendor with no hours is offered to no one
 *   and has no idea why. To stop taking bookings for a while, blocking the
 *   dates says so and comes back on its own.
 * - **Each shift ends after it starts**, on the same day.
 * - **Shifts on one day don't overlap**, or the gap a vendor meant to keep
 *   free could be swallowed and slots offered twice.
 */
export function windowsProblem(windows: readonly WorkingWindow[]): string | null {
  if (windows.length === 0) {
    return "Pick at least one day you work — clients can only book inside your hours. To take a break, block the dates instead.";
  }

  for (const window of windows) {
    if (window.startMinute >= window.endMinute) {
      return `${WEEKDAY_NAMES[window.dayOfWeek]} finishes before it starts.`;
    }
  }

  for (const dayOfWeek of WEEK_ORDER) {
    const forDay = windows
      .filter((window) => window.dayOfWeek === dayOfWeek)
      .sort((a, b) => a.startMinute - b.startMinute);
    if (forDay.length > MAX_SHIFTS_PER_DAY) {
      return `${WEEKDAY_NAMES[dayOfWeek]} has more than ${MAX_SHIFTS_PER_DAY} shifts.`;
    }
    for (let at = 1; at < forDay.length; at += 1) {
      if (forDay[at].startMinute < forDay[at - 1].endMinute) {
        return `${WEEKDAY_NAMES[dayOfWeek]}'s shifts overlap — start the later one after the earlier one finishes.`;
      }
    }
  }

  return null;
}

/** 540 -> "09:00". Midnight at the end of a day shows as 23:59, which a time field can hold. */
function toClock(minute: number): string {
  const safe = Math.max(0, Math.min(1_439, minute));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

/** "09:00" -> 540. Anything unparseable is 0, which weekProblem then catches. */
function toMinutes(clock: string): number {
  const [hours, minutes] = clock.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return 0;
  return hours * 60 + minutes;
}
