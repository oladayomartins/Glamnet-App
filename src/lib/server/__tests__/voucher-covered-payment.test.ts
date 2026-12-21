import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A booking a gift voucher pays for in full needs no card. It is secured as
 * it stands, including from NOT_STARTED, where the first card step failed or
 * never ran: before, the guarded write skipped NOT_STARTED, so the checkout
 * was told "secured" while the booking never confirmed.
 */

const db = vi.hoisted(() => {
  const db = {
    booking: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    bookingStatusEvent: { create: vi.fn() },
    notification: { createMany: vi.fn() },
    voucherRedemption: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  };
  return db;
});

const gateway = vi.hoisted(() => ({ mode: "stripe" as const, authorise: vi.fn(), void: vi.fn() }));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/payments", () => ({ paymentGateway: () => gateway, PaymentError: class extends Error {} }));
vi.mock("@/lib/server/email", () => ({ sendEmails: vi.fn(), sendEmail: vi.fn() }));
vi.mock("@/lib/server/notifications", () => ({
  deliverBookingNotice: vi.fn(),
  deliverBroadcastEmails: vi.fn(),
  formatAppointment: () => "Sat 10 Oct, 14:00",
}));

const { retryPayment, securePayment, startPayment } = await import("@/lib/server/payment-flow");

const now = new Date("2026-10-01T12:00:00Z");

/** A storefront booking: £80, two days off. */
function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: "b1",
    customerId: "c1",
    providerId: "p1",
    status: "ACCEPTED",
    source: "STOREFRONT",
    bookingType: "NORMAL",
    holdMethod: "card",
    appointmentStartAt: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1_000),
    paymentStatus: "NOT_STARTED",
    paymentIntentId: "",
    setupIntentId: "",
    holdAttempts: 0,
    totalInvoicePriceMinor: 8_000,
    tipMinor: 0,
    discountMinor: 0,
    customer: { email: "jade@example.test", name: "Jade", stripeCustomerId: "cus_1" },
    provider: { name: "Amara" },
    ...overrides,
  };
}

const voucher = (amountMinor: number) => ({ id: "r1", voucherId: "v1", bookingId: "b1", amountMinor, returnedMinor: 0, reversedAt: null });

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.booking.updateMany.mockResolvedValue({ count: 1 });
  db.booking.findUniqueOrThrow.mockResolvedValue(booking({ paymentStatus: "AUTHORISED" }));
  gateway.authorise.mockResolvedValue({ paymentIntentId: "pi_new", clientSecret: "secret", state: "PENDING_AUTHORISATION" });
  gateway.void.mockResolvedValue(undefined);
});

describe("a booking a voucher pays for in full", () => {
  it("is secured from NOT_STARTED, and the storefront booking confirms", async () => {
    db.booking.findUnique.mockResolvedValue(booking());
    db.voucherRedemption.findUnique.mockResolvedValue(voucher(8_000));

    await expect(startPayment("b1", now)).resolves.toEqual({ kind: "secured" });
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", paymentStatus: { in: ["PENDING_AUTHORISATION", "AUTHORISATION_FAILED", "CARD_SAVED", "NOT_STARTED"] } },
      data: expect.objectContaining({ paymentStatus: "AUTHORISED", paymentIntentId: "" }),
    });
    expect(db.booking.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { status: "CONFIRMED" } });
    expect(gateway.authorise).not.toHaveBeenCalled();
  });

  it("lets go of a hold still pending from before the voucher, once the booking no longer points at it", async () => {
    db.booking.findUnique.mockResolvedValue(booking({ paymentStatus: "PENDING_AUTHORISATION", paymentIntentId: "pi_old" }));
    db.voucherRedemption.findUnique.mockResolvedValue(voucher(8_000));

    await startPayment("b1", now);
    expect(db.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ paymentIntentId: "" }) }),
    );
    expect(gateway.void).toHaveBeenCalledWith("pi_old");
  });

  it("can be finished from the checkout's card step when the first start never got going", async () => {
    db.booking.findUnique.mockResolvedValue(booking());
    db.voucherRedemption.findUnique.mockResolvedValue(voucher(8_000));
    await expect(retryPayment("b1", "c1", now, { method: "card" })).resolves.toEqual({ kind: "secured" });
  });
});

describe("without a voucher covering it all", () => {
  it("never secures a NOT_STARTED booking: it starts a hold for the rest", async () => {
    db.booking.findUnique.mockResolvedValue(booking());
    db.voucherRedemption.findUnique.mockResolvedValue(voucher(3_000));

    await expect(startPayment("b1", now)).resolves.toMatchObject({ kind: "card" });
    expect(gateway.authorise).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 5_000 }));
    expect(db.booking.updateMany).not.toHaveBeenCalled();
  });

  it("keeps the ordinary claim closed to NOT_STARTED", async () => {
    await securePayment("b1", { paymentStatus: "AUTHORISED" }, now);
    expect(db.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "b1", paymentStatus: { in: ["PENDING_AUTHORISATION", "AUTHORISATION_FAILED", "CARD_SAVED"] } } }),
    );
  });

  it("still refuses a new card once one is in place", async () => {
    db.booking.findUnique.mockResolvedValue(booking({ paymentStatus: "AUTHORISED" }));
    await expect(retryPayment("b1", "c1", now)).rejects.toMatchObject({ status: 409 });
  });
});
