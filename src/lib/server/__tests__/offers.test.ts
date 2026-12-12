import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uk, ukAt } from "@/lib/domain/__tests__/uk-clock";
import type { ProviderSchedule, WorkingWindow } from "@/lib/domain/availability";
import type { MatchCandidate } from "@/lib/domain/matching";

const db = vi.hoisted(() => ({
  provider: { findMany: vi.fn() },
  hub: { findUnique: vi.fn() },
  service: { findMany: vi.fn() },
  providerService: { findMany: vi.fn() },
  platformFeeConfig: { findFirst: vi.fn() },
  emergencyPricingConfig: { findFirst: vi.fn() },
}));
const loadCandidates = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/schedules", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server/schedules")>()),
  loadCandidates,
}));

const { bestService, compareOffers, earliestStart, searchOffers } = await import("@/lib/server/offers");
const { quoteBooking } = await import("@/lib/server/booking-service");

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

describe("a vendor's own price, from search card to checkout", () => {
  // Amara's link overrides the catalogue: £110 and 200 minutes for Knotless
  // Braids, where the catalogue says £120 and 180 minutes.
  const now = uk("2026-04-01T08:00");
  const hub = { id: "hub-s11", city: "Sheffield", sector: "S11", name: "Sheffield", travelFeeMinor: 500, latitude: null, longitude: null };
  const braids = {
    id: "braids",
    name: "Knotless Braids",
    description: "Full head knotless braids",
    category: "Afro & Textured",
    kind: "SERVICE",
    priceMinor: 12_000,
    durationMinutes: 180,
    isActive: true,
  };
  const amaraLink = { serviceId: "braids", priceMinor: 11_000, durationMinutes: 200 };
  const candidate = (providerId: string, rating: number): MatchCandidate => ({
    providerId,
    sectors: ["S11"],
    serviceIds: ["braids"],
    rating,
    completedBookings: 0,
    schedule: schedule({ providerId }),
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    vi.clearAllMocks();
    db.provider.findMany.mockResolvedValue([
      {
        id: "amara",
        name: "Amara Okafor",
        slug: "amara-braids",
        rating: 4.9,
        completedBookings: 214,
        avatarUrl: "",
        latitude: null,
        longitude: null,
        hub,
        services: [{ priceMinor: amaraLink.priceMinor, durationMinutes: amaraLink.durationMinutes, service: braids }],
        availability: ALL_WEEK,
        timeOff: [],
        bookings: [],
        _count: { bookings: 0 },
      },
    ]);
    db.hub.findUnique.mockResolvedValue(hub);
    db.service.findMany.mockResolvedValue([braids]);
    db.providerService.findMany.mockResolvedValue([amaraLink]);
    db.platformFeeConfig.findFirst.mockResolvedValue(null);
    db.emergencyPricingConfig.findFirst.mockResolvedValue(null);
    // A better-rated vendor is free too: an open broadcast would reach them.
    loadCandidates.mockResolvedValue([candidate("other", 5), candidate("amara", 4.9)]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("prices the search card on the vendor's menu, and checkout charges the same", async () => {
    const [offer] = await searchOffers({ query: "knotless braids", at: uk("2026-04-02T10:00").toISOString() });
    expect(offer.durationMinutes).toBe(200);
    expect(offer.reservedMinutes).toBe(215);

    const quote = await quoteBooking(
      { hubId: offer.hubId, serviceIds: [offer.serviceId], appointmentStartAt: offer.startAt, providerId: offer.providerId },
      now,
    );

    expect(quote.basket[0].priceMinor).toBe(11_000);
    expect(quote.serviceDurationMinutes).toBe(200);
    expect(quote.price.totalMinor).toBe(offer.totalMinor);
    expect(quote.bookingType).toBe(offer.bookingType);
    // Booked at Amara's price, so only Amara may take it.
    expect(quote.eligibleProviderIds).toEqual(["amara"]);
  });

  it("filters on the vendor's price, not the catalogue's", async () => {
    // £110 plus fees fits under £120; the £120 catalogue price plus fees does not.
    const at = uk("2026-04-02T10:00").toISOString();
    expect(await searchOffers({ query: "braids", at, maxPriceMinor: 12_000 })).toHaveLength(1);
  });

  it("keeps an open broadcast at catalogue prices", async () => {
    const quote = await quoteBooking(
      { hubId: hub.id, serviceIds: ["braids"], appointmentStartAt: uk("2026-04-02T10:00") },
      now,
    );
    expect(quote.basket[0].priceMinor).toBe(12_000);
    expect(db.providerService.findMany).not.toHaveBeenCalled();
    expect(quote.eligibleProviderIds).toEqual(["other", "amara"]);
  });

  it("finds nobody when the chosen vendor doesn't do the service", async () => {
    db.providerService.findMany.mockResolvedValue([]);
    const quote = await quoteBooking(
      { hubId: hub.id, serviceIds: ["braids"], appointmentStartAt: uk("2026-04-02T10:00"), providerId: "amara" },
      now,
    );
    expect(quote.eligibleProviderIds).toEqual([]);
  });
});
