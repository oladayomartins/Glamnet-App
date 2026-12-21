import { beforeEach, describe, expect, it, vi } from "vitest";

/** The gift voucher money GLAMNET must keep in Stripe (Finance page). */

const db = vi.hoisted(() => ({
  giftVoucher: { aggregate: vi.fn() },
  voucherRedemption: { findMany: vi.fn() },
  booking: { findMany: vi.fn() },
}));
vi.mock("@/lib/server/prisma", () => ({ prisma: db }));

const { voucherLiability } = await import("../admin/insights");
const now = new Date("2026-12-21T12:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  db.giftVoucher.aggregate.mockImplementation(async ({ where }: { where: { expiresAt: { gt?: Date } } }) =>
    where.expiresAt.gt ? { _count: 3, _sum: { balanceMinor: 12_500 } } : { _sum: { balanceMinor: 2_000 } },
  );
});

describe("gift voucher money to cover", () => {
  it("adds what's unspent on live vouchers to what's applied to bookings whose vendor isn't paid yet", async () => {
    db.voucherRedemption.findMany.mockResolvedValue([
      { bookingId: "b1", amountMinor: 5_000, returnedMinor: 0 },
      { bookingId: "b2", amountMinor: 3_000, returnedMinor: 1_000 },
      { bookingId: "b3", amountMinor: 4_000, returnedMinor: 0 },
    ]);
    // b3's vendor has been paid: its money already left the balance.
    db.booking.findMany.mockResolvedValue([{ id: "b1" }, { id: "b2" }]);

    await expect(voucherLiability(now)).resolves.toEqual({
      totalMinor: 12_500 + 5_000 + 2_000,
      unspent: { vouchers: 3, amountMinor: 12_500 },
      applied: { bookings: 2, amountMinor: 7_000 },
      expiredMinor: 2_000,
    });
    expect(db.booking.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["b1", "b2", "b3"] }, transferId: "" },
      select: { id: true },
    });
  });

  it("counts only spendable vouchers: paid for, not cancelled, not expired", async () => {
    db.voucherRedemption.findMany.mockResolvedValue([]);
    await voucherLiability(now);

    expect(db.giftVoucher.aggregate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { paidAt: { not: null }, cancelledAt: null, expiresAt: { gt: now }, balanceMinor: { gt: 0 } },
      }),
    );
    expect(db.booking.findMany).not.toHaveBeenCalled();
  });
});
