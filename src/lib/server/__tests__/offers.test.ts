import { describe, expect, it } from "vitest";
import { uk, ukAt } from "@/lib/domain/__tests__/uk-clock";
import { bestService, checkoutFees, compareOffers, earliestStart, menuFor, otherServices } from "@/lib/server/offers";
import { DEFAULT_FEE_RATES } from "@/lib/domain/fee-rates";
import type { ProviderSchedule, WorkingWindow } from "@/lib/domain/availability";

const local = uk;

const ALL_WEEK: WorkingWindow[] = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
  dayOfWeek,
  startMinute: 9 * 60,
  endMinute: 18 * 60,
}));

const schedule = (overrides: Partial<ProviderSchedule> = {}): ProviderSchedule => ({
  providerId: "p1",
  workingWindows: ALL_WEEK,
  reservations: [],
  blocks: [],
  ...overrides,
});

describe("earliestStart", () => {
  it("offers the start of the working day when nothing is booked", () => {
    const start = earliestStart(schedule(), 60, local("2026-04-01T07:00:00"));
    expect(ukAt(start!).hour).toBe(9);
  });

  it("never offers a time already in the past", () => {
    const now = local("2026-04-01T13:20:00");
    const start = earliestStart(schedule(), 60, now);
    expect(start!.getTime()).toBeGreaterThanOrEqual(now.getTime());
  });

  it("respects the transition period, not just the appointment", () => {
    // Booked 09:00–17:00 inclusive of transition. A 60-minute service needs
    // 75 minutes, so 17:00 does not fit before 18:00 but 17:00 + 75 would
    // overrun — the first legal start is tomorrow.
    const busy = schedule({
      reservations: [
        {
          startAt: local("2026-04-01T09:00:00"),
          endAt: local("2026-04-01T17:00:00"),
        },
      ],
    });

    const start = earliestStart(busy, 60, local("2026-04-01T08:00:00"));
    expect(ukAt(start!).day).toBe(2);
    expect(ukAt(start!).hour).toBe(9);
  });

  it("skips a blocked day entirely", () => {
    const off = schedule({
      blocks: [
        {
          startAt: local("2026-04-01T00:00:00"),
          endAt: local("2026-04-02T00:00:00"),
        },
      ],
    });

    expect(ukAt(earliestStart(off, 60, local("2026-04-01T08:00:00"))!).day).toBe(2);
  });

  it("gives up rather than reaching past the horizon", () => {
    // Not a working day anywhere in the week: there is no answer to find, and
    // an offer without a real start must not be shown at all.
    const never = schedule({ workingWindows: [] });
    expect(earliestStart(never, 60, local("2026-04-01T08:00:00"))).toBeNull();
  });
});

describe("compareOffers", () => {
  const offer = (iso: string, rating: number, completed = 0) => ({
    startAt: local(iso),
    rating,
    completedBookings: completed,
  });

  it("puts the soonest first, whatever the rating", () => {
    const sooner = offer("2026-04-01T10:00:00", 3.9);
    const better = offer("2026-04-03T10:00:00", 5);

    expect([better, sooner].sort(compareOffers)[0]).toBe(sooner);
  });

  it("breaks a tie on rating, then on completed work", () => {
    const a = offer("2026-04-01T10:00:00", 4.5, 2);
    const b = offer("2026-04-01T10:00:00", 4.9, 0);
    const c = offer("2026-04-01T10:00:00", 4.5, 9);

    expect([a, b, c].sort(compareOffers)).toEqual([b, c, a]);
  });
});

describe("bestService", () => {
  const menu = [
    { id: "kb", name: "Knotless Braids", description: "Mid-back knotless", category: "Afro & Textured", priceMinor: 12_000 },
    { id: "fb", name: "Fulani / Tribal Braids", description: "Cornrows and open braids", category: "Afro & Textured", priceMinor: 9_000 },
    { id: "gm", name: "Gel Manicure", description: "Long-lasting gel polish", category: "Manicures & Pedicures", priceMinor: 3_000 },
    { id: "gt", name: "Gele Tie", description: "Headwrap for occasions", category: "MUA Glam & Asian Bridal", priceMinor: 2_500 },
  ];

  it("understands plurals and everyday words, not only the exact phrase", () => {
    expect(bestService("nails", menu, "Ada")?.id).toBe("gm");
    expect(bestService("plaits", menu, "Ada")?.id).toBe("fb"); // braids, cheapest of the two
    expect(bestService("I need knotless braids", menu, "Ada")?.id).toBe("kb");
  });

  it("still matches a literal phrase in a description", () => {
    expect(bestService("headwrap", menu, "Ada")?.id).toBe("gt");
  });

  it("finds a vendor by name, offering their cheapest service", () => {
    expect(bestService("folly", menu, "FollykHair")?.id).toBe("gt");
  });

  it("returns nothing when nothing answers the query", () => {
    expect(bestService("tattoo", menu, "Ada")).toBeNull();
  });

  it("offers the cheapest service for an empty query", () => {
    expect(bestService("", menu, "Ada")?.id).toBe("gt");
  });
});

describe("otherServices", () => {
  const menu = [
    { id: "kb", name: "Knotless Braids", description: "", category: "Afro & Textured", priceMinor: 12_000, durationMinutes: 300 },
    { id: "fb", name: "Fulani / Tribal Braids", description: "", category: "Afro & Textured", priceMinor: 9_000, durationMinutes: 240 },
    { id: "gm", name: "Gel Manicure", description: "", category: "Manicures & Pedicures", priceMinor: 3_000, durationMinutes: 60 },
    { id: "gt", name: "Gele Tie", description: "", category: "MUA Glam & Asian Bridal", priceMinor: 2_500, durationMinutes: 30 },
  ];

  it("leaves out the service already shown and lists the cheapest first", () => {
    expect(otherServices("", menu, "gt").map((s) => s.id)).toEqual(["gm", "fb", "kb"]);
  });

  it("puts what also answers the search first", () => {
    expect(otherServices("braids", menu, "fb").map((s) => s.id)).toEqual(["kb", "gt", "gm"]);
  });

  it("stops at the limit and carries the menu price", () => {
    const [first, ...rest] = otherServices("", menu, "kb", 2);
    expect(rest).toHaveLength(1);
    expect(first).toEqual({ id: "gt", name: "Gele Tie", fromMinor: 2_500, durationMinutes: 30 });
  });
});

describe("menuFor", () => {
  const service = { id: "kb", priceMinor: 12_000, durationMinutes: 200, isActive: true, kind: "SERVICE" };
  const links = [
    { priceMinor: 11_000, durationMinutes: 180, service },
    { priceMinor: null, durationMinutes: null, service: { ...service, id: "fb", priceMinor: 9_000 } },
    { priceMinor: 500, durationMinutes: 10, service: { ...service, id: "add", kind: "ADDON" } },
    { priceMinor: 500, durationMinutes: 10, service: { ...service, id: "off", isActive: false } },
  ];

  it("uses the vendor's own price and duration for a direct booking", () => {
    expect(menuFor(links, "DIRECT").map((s) => [s.id, s.priceMinor, s.durationMinutes])).toEqual([
      ["kb", 11_000, 180],
      ["fb", 9_000, 200],
    ]);
  });

  it("uses the catalogue for a broadcast, which prices before any vendor is chosen", () => {
    expect(menuFor(links, "BROADCAST").map((s) => [s.id, s.priceMinor, s.durationMinutes])).toEqual([
      ["kb", 12_000, 200],
      ["fb", 9_000, 200],
    ]);
  });
});

describe("checkoutFees", () => {
  it("matches the storefront: no travel fee at the vendor's own place", () => {
    expect(checkoutFees("DIRECT", "VENDOR_PREMISES", 500, DEFAULT_FEE_RATES)).toEqual({
      travelFeeMinor: 0,
      trustFeeMinor: DEFAULT_FEE_RATES.trustFeeMinor,
    });
    expect(checkoutFees("DIRECT", "CUSTOMER_ADDRESS", 500, DEFAULT_FEE_RATES).travelFeeMinor).toBe(500);
  });

  it("matches the broadcast checkout otherwise", () => {
    expect(checkoutFees("BROADCAST", "VENDOR_PREMISES", 500, DEFAULT_FEE_RATES)).toEqual({
      travelFeeMinor: 500,
      trustFeeMinor: DEFAULT_FEE_RATES.trustFeeMinor,
    });
  });
});
