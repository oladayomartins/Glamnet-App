import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Every way a booking ends without being paid for gives its gift voucher
 * value back: a broadcast nobody took, a card never secured, a checkout left
 * half-done. Nothing was taken, so nothing of the voucher was spent.
 */

const db = vi.hoisted(() => {
  const db = {
    booking: { findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    bookingStatusEvent: { create: vi.fn(), createMany: vi.fn() },
    bookingBroadcast: { updateMany: vi.fn() },
    notification: { create: vi.fn() },
    voucherRedemption: { findUnique: vi.fn(), updateMany: vi.fn() },
    giftVoucher: { update: vi.fn() },
    $transaction: vi.fn(),
  };
  return db;
});

const gateway = vi.hoisted(() => ({ void: vi.fn() }));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/payments", () => ({ paymentGateway: () => gateway, PaymentError: class extends Error {} }));
vi.mock("@/lib/server/email", () => ({ sendEmails: vi.fn(), sendEmail: vi.fn() }));
vi.mock("@/lib/server/notifications", () => ({
  deliverBookingNotice: vi.fn(),
  deliverBroadcastEmails: vi.fn(),
  formatAppointment: () => "Sat 10 Oct, 14:00",
}));

const { expireUnansweredBroadcasts, runPaymentSweep } = await import("@/lib/server/payment-flow");
const { releaseAbandonedCheckouts } = await import("@/lib/server/storefront");

const now = new Date("2026-10-01T12:00:00Z");
const claim = { id: "r1", voucherId: "v1", bookingId: "b1", amountMinor: 6_000, returnedMinor: 0, reversedAt: null };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.booking.findMany.mockResolvedValue([]);
  db.booking.updateMany.mockResolvedValue({ count: 1 });
  db.voucherRedemption.findUnique.mockResolvedValue(claim);
  db.voucherRedemption.updateMany.mockResolvedValue({ count: 1 });
  gateway.void.mockResolvedValue(undefined);
});

const returnedToVoucher = () =>
  expect(db.giftVoucher.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { balanceMinor: { increment: 6_000 } } });

describe("a booking ended for want of payment or a vendor", () => {
  it("returns the voucher when nobody accepts a broadcast", async () => {
    db.booking.findMany.mockResolvedValue([
      { id: "b1", status: "BROADCAST", providerId: null, bookingType: "NORMAL", paymentStatus: "AUTHORISED", paymentIntentId: "pi_1" },
    ]);
    await expect(expireUnansweredBroadcasts(now, "b1")).resolves.toBe(1);
    expect(gateway.void).toHaveBeenCalledWith("pi_1");
    returnedToVoucher();
  });

  it("returns the voucher when the card was never secured before the appointment", async () => {
    db.booking.findMany.mockImplementation(async ({ where }: { where: { paymentStatus?: unknown } }) =>
      JSON.stringify(where.paymentStatus) === JSON.stringify({ in: ["AUTHORISATION_FAILED"] })
        ? [
            {
              id: "b1",
              status: "CONFIRMED",
              providerId: "p1",
              bookingType: "NORMAL",
              paymentStatus: "AUTHORISATION_FAILED",
              paymentIntentId: "",
              appointmentStartAt: now,
              customer: { name: "Jade", email: "jade@example.test" },
              provider: null,
            },
          ]
        : [],
    );
    await expect(runPaymentSweep(now)).resolves.toMatchObject({ cancelled: 1 });
    returnedToVoucher();
  });

  it("gives nothing back twice: a booking already ended is left alone", async () => {
    db.booking.findMany.mockResolvedValue([
      { id: "b1", status: "BROADCAST", providerId: null, bookingType: "NORMAL", paymentStatus: "AUTHORISED", paymentIntentId: "pi_1" },
    ]);
    db.booking.updateMany.mockResolvedValue({ count: 0 });
    await expect(expireUnansweredBroadcasts(now, "b1")).resolves.toBe(0);
    expect(db.giftVoucher.update).not.toHaveBeenCalled();
  });
});

describe("a storefront checkout left half-done", () => {
  it("returns the voucher along with letting go of the hold", async () => {
    db.booking.findMany
      .mockResolvedValueOnce([{ id: "b1", paymentIntentId: "pi_1" }]) // stale
      .mockResolvedValueOnce([{ id: "b1" }]); // still claimable
    await releaseAbandonedCheckouts("p1", now);
    expect(gateway.void).toHaveBeenCalledWith("pi_1");
    returnedToVoucher();
  });

  it("leaves the voucher on a checkout that authorised at the last moment", async () => {
    db.booking.findMany.mockResolvedValueOnce([{ id: "b1", paymentIntentId: "pi_1" }]).mockResolvedValueOnce([]);
    await releaseAbandonedCheckouts("p1", now);
    expect(db.giftVoucher.update).not.toHaveBeenCalled();
  });
});
