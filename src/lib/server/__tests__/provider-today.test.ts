import { beforeEach, describe, expect, it, vi } from "vitest";

const db = {
  provider: { findUnique: vi.fn() },
  booking: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
};
vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
const { getProviderToday } = await import("@/lib/server/provider-today");

const now = new Date("2026-10-07T08:00:00Z");
const at = new Date("2026-10-07T10:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  db.provider.findUnique.mockResolvedValue({ isAcceptingWork: true });
  db.booking.findFirst.mockResolvedValue(null);
  db.booking.count.mockResolvedValue(0);
});

describe("getProviderToday", () => {
  it("leaves unpaid checkouts out of every figure", async () => {
    db.booking.findMany.mockResolvedValue([]);
    await getProviderToday("p1", now);
    const unpaid = { status: "ACCEPTED", paymentStatus: { in: ["NOT_STARTED", "PENDING_AUTHORISATION"] } };
    for (const query of [db.booking.findMany, db.booking.findFirst, db.booking.count]) {
      expect(query.mock.calls[0][0].where.NOT).toEqual(unpaid);
    }
  });

  it("keeps a booking whose card failed, without its earnings", async () => {
    db.booking.findMany.mockResolvedValue([
      { status: "CONFIRMED", paymentStatus: "AUTHORISED", providerEarningsMinor: 5_000, appointmentStartAt: at },
      { status: "CONFIRMED", paymentStatus: "AUTHORISATION_FAILED", providerEarningsMinor: 3_000, appointmentStartAt: at },
    ]);
    expect(await getProviderToday("p1", now)).toMatchObject({
      todayJobCount: 2,
      todayEarningsMinor: 5_000,
      weekEarningsMinor: 5_000,
    });
  });
});
