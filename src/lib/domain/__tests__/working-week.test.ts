import { describe, expect, it } from "vitest";
import {
  defaultWorkingWeek,
  weekFromWindows,
  weekProblem,
  weekToWindows,
  windowsProblem,
  nextShift,
  type WorkingDay,
} from "@/lib/domain/working-week";

/** The default week with one day's shifts replaced. */
function withShifts(label: string, shifts: WorkingDay["shifts"]): WorkingDay[] {
  return defaultWorkingWeek().map((d) => (d.label === label ? { ...d, working: true, shifts } : d));
}

describe("defaultWorkingWeek", () => {
  it("runs Monday first, the way a vendor reads their own week", () => {
    expect(defaultWorkingWeek().map((d) => d.label)).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
      "Sunday",
    ]);
  });

  it("arrives pre-ticked Monday to Saturday, 9 to 6", () => {
    // The point of the step is that an ordinary week is one tap. An empty
    // week would be the same dead end as having no step at all.
    const week = defaultWorkingWeek();
    expect(week.filter((d) => d.working).map((d) => d.label)).toEqual([
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ]);
    expect(week.every((d) => d.shifts.length === 1 && d.shifts[0].start === "09:00" && d.shifts[0].end === "18:00")).toBe(true);
  });

  it("leaves Sunday off rather than advertising hours nobody keeps", () => {
    expect(defaultWorkingWeek().find((d) => d.label === "Sunday")?.working).toBe(false);
  });
});

describe("weekFromWindows", () => {
  it("falls back to the default week when nothing is saved", () => {
    expect(weekFromWindows([])).toEqual(defaultWorkingWeek());
  });

  it("reflects exactly the days that are saved", () => {
    const week = weekFromWindows([
      { dayOfWeek: 2, startMinute: 600, endMinute: 1_200 },
    ]);
    expect(week.filter((d) => d.working).map((d) => d.label)).toEqual(["Tuesday"]);
    const tuesday = week.find((d) => d.label === "Tuesday")!;
    expect(tuesday.shifts).toEqual([{ start: "10:00", end: "20:00" }]);
  });

  it("keeps a split day as its shifts, so saving it doesn't offer the break", () => {
    const saved = [
      { dayOfWeek: 6, startMinute: 840, endMinute: 1_200 },
      { dayOfWeek: 6, startMinute: 480, endMinute: 720 },
    ];
    const week = weekFromWindows(saved);
    expect(week.find((d) => d.label === "Saturday")!.shifts).toEqual([
      { start: "08:00", end: "12:00" },
      { start: "14:00", end: "20:00" },
    ]);
    expect(weekToWindows(week)).toEqual([
      { dayOfWeek: 6, startMinute: 480, endMinute: 720 },
      { dayOfWeek: 6, startMinute: 840, endMinute: 1_200 },
    ]);
  });

  it("shows a shift that runs to midnight in a form a time field can hold", () => {
    const week = weekFromWindows([{ dayOfWeek: 5, startMinute: 1_080, endMinute: 1_440 }]);
    expect(week.find((d) => d.label === "Friday")!.shifts).toEqual([{ start: "18:00", end: "23:59" }]);
  });
});

describe("weekToWindows", () => {
  it("sends only the days actually worked", () => {
    expect(weekToWindows(defaultWorkingWeek())).toHaveLength(6);
    expect(weekToWindows(defaultWorkingWeek()).map((w) => w.dayOfWeek)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });

  it("converts clock strings to the minutes the engine stores", () => {
    const [monday] = weekToWindows(defaultWorkingWeek());
    expect(monday).toEqual({ dayOfWeek: 1, startMinute: 540, endMinute: 1_080 });
  });

  it("sends nothing when no day is worked", () => {
    const none = defaultWorkingWeek().map((d) => ({ ...d, working: false }));
    expect(weekToWindows(none)).toEqual([]);
  });
});

describe("weekProblem", () => {
  it("passes an ordinary week", () => {
    expect(weekProblem(defaultWorkingWeek())).toBeNull();
  });

  it("refuses a week with no days — the bug this step exists to prevent", () => {
    const none = defaultWorkingWeek().map((d) => ({ ...d, working: false }));
    expect(weekProblem(none)).toMatch(/at least one day/i);
  });

  it("names the day that finishes before it starts", () => {
    const week = defaultWorkingWeek().map((d) =>
      d.label === "Thursday" ? { ...d, shifts: [{ start: "18:00", end: "09:00" }] } : d,
    );
    expect(weekProblem(week)).toBe("Thursday finishes before it starts.");
  });

  it("rejects a zero-length day", () => {
    const week = defaultWorkingWeek().map((d) =>
      d.label === "Monday" ? { ...d, shifts: [{ start: "09:00", end: "09:00" }] } : d,
    );
    expect(weekProblem(week)).toMatch(/Monday/);
  });

  it("ignores a broken day that is not worked", () => {
    const week = defaultWorkingWeek().map((d) =>
      d.label === "Sunday" ? { ...d, shifts: [{ start: "20:00", end: "06:00" }] } : d,
    );
    expect(weekProblem(week)).toBeNull();
  });

  it("passes a split day and refuses overlapping shifts", () => {
    expect(weekProblem(withShifts("Wednesday", [{ start: "08:00", end: "12:00" }, { start: "14:00", end: "20:00" }]))).toBeNull();
    expect(weekProblem(withShifts("Wednesday", [{ start: "08:00", end: "12:00" }, { start: "12:00", end: "20:00" }]))).toBeNull();
    expect(weekProblem(withShifts("Wednesday", [{ start: "14:00", end: "20:00" }, { start: "08:00", end: "15:00" }]))).toMatch(
      /Wednesday's shifts overlap/,
    );
  });

  it("names the split shift that finishes before it starts", () => {
    expect(weekProblem(withShifts("Friday", [{ start: "08:00", end: "12:00" }, { start: "20:00", end: "14:00" }]))).toBe(
      "Friday finishes before it starts.",
    );
  });
});

describe("windowsProblem (what the API enforces)", () => {
  it("refuses an empty week, pointing at blocking dates for a break", () => {
    expect(windowsProblem([])).toMatch(/at least one day.*block the dates/i);
  });

  it("refuses overlaps and too many shifts on a day", () => {
    expect(
      windowsProblem([
        { dayOfWeek: 1, startMinute: 540, endMinute: 1_080 },
        { dayOfWeek: 1, startMinute: 540, endMinute: 1_080 },
      ]),
    ).toMatch(/Monday's shifts overlap/);
    const four = [0, 1, 2, 3].map((at) => ({ dayOfWeek: 2, startMinute: at * 120, endMinute: at * 120 + 60 }));
    expect(windowsProblem(four)).toMatch(/Tuesday has more than 3 shifts/);
  });

  it("allows the same hours on different days", () => {
    expect(
      windowsProblem([
        { dayOfWeek: 1, startMinute: 540, endMinute: 1_080 },
        { dayOfWeek: 2, startMinute: 540, endMinute: 1_080 },
      ]),
    ).toBeNull();
  });
});

describe("nextShift", () => {
  it("starts an hour after the day's last shift, without overlapping it", () => {
    const [monday] = defaultWorkingWeek();
    expect(nextShift(monday)).toEqual({ start: "19:00", end: "22:00" });
    const late = { ...monday, shifts: [{ start: "18:00", end: "23:30" }] };
    const added = nextShift(late);
    expect(added).toEqual({ start: "23:30", end: "23:59" });
    expect(weekProblem(withShifts("Monday", [...late.shifts, added]))).toBeNull();
  });
});
