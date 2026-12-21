import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Putting a gift voucher on a booking, taking it off, and giving its value
 * back — in whole or in part.
 *
 * A voucher may only go on or come off a live booking whose card isn't held
 * yet. A hold the customer was part-way through is let go, so it can't then
 * go through for the old amount.
 */

const db = vi.hoisted(() => {
  const db = {
    booking: { findUnique: vi.fn(), updateMany: vi.fn() },
    giftVoucher: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    voucherRedemption: { findUnique: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(),
  };
  return db;
});

const gateway = vi.hoisted(() => ({ void: vi.fn() }));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/payments", () => ({ paymentGateway: () => gateway, PaymentError: class extends Error {} }));
vi.mock("@/lib/server/email", () => ({ sendEmails: vi.fn() }));

const {
  applyVoucherToBooking,
  keepVoucherValue,
  removeVoucherFromBooking,
  reverseVoucherClaim,
  voucherAppliedToBooking,
} = await import("@/lib/server/gift-vouchers");

const now = new Date("2026-10-01T12:00:00Z");

const claim = (overrides: Record<string, unknown> = {}) => ({
  id: "r1",
  voucherId: "v1",
  bookingId: "b1",
  amountMinor: 6_000,
  returnedMinor: 0,
  reversedAt: null,
  ...overrides,
});

const booking = (overrides: Record<string, unknown> = {}) => ({
  id: "b1",
  customerId: "c1",
  status: "ACCEPTED",
  paymentStatus: "CARD_SAVED",
  paymentIntentId: "",
  totalInvoicePriceMinor: 10_000,
  tipMinor: 0,
  discountMinor: 0,
  ...overrides,
});

const liveVoucher = {
  id: "v1",
  code: "GLAM-ABCD-EFGH",
  balanceMinor: 6_000,
  paidAt: new Date("2026-09-01T00:00:00Z"),
  cancelledAt: null,
  expiresAt: new Date("2028-09-01T00:00:00Z"),
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.voucherRedemption.updateMany.mockResolvedValue({ count: 1 });
  db.booking.updateMany.mockResolvedValue({ count: 1 });
  db.giftVoucher.findUnique.mockResolvedValue(liveVoucher);
  db.giftVoucher.updateMany.mockResolvedValue({ count: 1 });
  gateway.void.mockResolvedValue(undefined);
});

describe("giving voucher value back", () => {
  it("keeps part and returns the rest, once", async () => {
    db.voucherRedemption.findUnique.mockResolvedValue(claim());
    await expect(keepVoucherValue("b1", 800, now)).resolves.toEqual({ restoredMinor: 5_200 });
    expect(db.voucherRedemption.updateMany).toHaveBeenCalledWith({
      where: { bookingId: "b1", reversedAt: null, returnedMinor: 0 },
      data: { returnedMinor: 5_200 },
    });
    expect(db.giftVoucher.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { balanceMinor: { increment: 5_200 } } });

    // Run again: the booking already holds only £8, so nothing more goes back.
    vi.clearAllMocks();
    db.voucherRedemption.findUnique.mockResolvedValue(claim({ returnedMinor: 5_200 }));
    await expect(keepVoucherValue("b1", 800, now)).resolves.toEqual({ restoredMinor: 0 });
    expect(db.giftVoucher.update).not.toHaveBeenCalled();
  });

  it("counts only what the booking still holds", async () => {
    db.voucherRedemption.findUnique.mockResolvedValue(claim({ returnedMinor: 5_200 }));
    await expect(voucherAppliedToBooking("b1")).resolves.toBe(800);
  });

  it("reverses only the part not already returned", async () => {
    db.voucherRedemption.findUnique.mockResolvedValue(claim({ returnedMinor: 5_200 }));
    await expect(reverseVoucherClaim("b1", now)).resolves.toEqual({ restoredMinor: 800 });
    expect(db.giftVoucher.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { balanceMinor: { increment: 800 } } });
  });

  it("treats keeping nothing as a full reversal", async () => {
    db.voucherRedemption.findUnique.mockResolvedValue(claim());
    await expect(keepVoucherValue("b1", 0, now)).resolves.toEqual({ restoredMinor: 6_000 });
    expect(db.voucherRedemption.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { reversedAt: now } }));
  });
});

describe("applying a voucher at the checkout", () => {
  it("lets go of a pending hold once the voucher is claimed, so it can't go through for the full amount", async () => {
    db.booking.findUnique.mockResolvedValue(booking({ paymentStatus: "PENDING_AUTHORISATION", paymentIntentId: "pi_full" }));
    const claimed = await applyVoucherToBooking({ bookingId: "b1", customerId: "c1", code: "GLAM-ABCD-EFGH" }, now);

    expect(claimed).toMatchObject({ appliedMinor: 6_000, cardChargeMinor: 4_000 });
    expect(db.voucherRedemption.create).toHaveBeenCalledWith({ data: { voucherId: "v1", bookingId: "b1", amountMinor: 6_000 } });
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", paymentStatus: "PENDING_AUTHORISATION", paymentIntentId: "pi_full" },
      data: { paymentIntentId: "" },
    });
    expect(gateway.void).toHaveBeenCalledWith("pi_full");
  });

  it("puts the voucher back if the card authorised for the full amount meanwhile", async () => {
    db.booking.findUnique.mockResolvedValue(booking({ paymentStatus: "PENDING_AUTHORISATION", paymentIntentId: "pi_full" }));
    db.booking.updateMany.mockResolvedValue({ count: 0 });
    db.voucherRedemption.findUnique.mockResolvedValue(claim());

    await expect(
      applyVoucherToBooking({ bookingId: "b1", customerId: "c1", code: "GLAM-ABCD-EFGH" }, now),
    ).rejects.toMatchObject({ status: 409 });
    expect(gateway.void).not.toHaveBeenCalled();
    expect(db.giftVoucher.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { balanceMinor: { increment: 6_000 } } });
  });

  it("applies to a saved card without touching any hold", async () => {
    db.booking.findUnique.mockResolvedValue(booking());
    await applyVoucherToBooking({ bookingId: "b1", customerId: "c1", code: "GLAM-ABCD-EFGH" }, now);
    expect(db.booking.updateMany).not.toHaveBeenCalled();
    expect(gateway.void).not.toHaveBeenCalled();
  });

  it.each([
    ["an authorised hold", { paymentStatus: "AUTHORISED" }],
    ["a cancelled booking", { status: "CANCELLED", paymentStatus: "VOIDED" }],
    ["an expired checkout", { status: "EXPIRED", paymentStatus: "NOT_STARTED" }],
  ])("refuses %s, claiming nothing", async (_label, state) => {
    db.booking.findUnique.mockResolvedValue(booking(state));
    await expect(
      applyVoucherToBooking({ bookingId: "b1", customerId: "c1", code: "GLAM-ABCD-EFGH" }, now),
    ).rejects.toMatchObject({ status: 409 });
    expect(db.voucherRedemption.create).not.toHaveBeenCalled();
  });

  it("refuses someone else's booking", async () => {
    db.booking.findUnique.mockResolvedValue(booking({ customerId: "c2" }));
    await expect(
      applyVoucherToBooking({ bookingId: "b1", customerId: "c1", code: "GLAM-ABCD-EFGH" }, now),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("taking a voucher off", () => {
  it.each(["REFUNDED", "PARTIALLY_REFUNDED", "VOIDED", "ESCROW_RELEASED", "AUTHORISED"])(
    "refuses once the payment is %s, giving nothing back",
    async (paymentStatus) => {
      db.booking.findUnique.mockResolvedValue(booking({ status: "PAYMENT_RELEASED", paymentStatus }));
      db.voucherRedemption.findUnique.mockResolvedValue(claim());
      await expect(removeVoucherFromBooking({ bookingId: "b1", customerId: "c1" }, now)).rejects.toMatchObject({ status: 409 });
      expect(db.giftVoucher.update).not.toHaveBeenCalled();
    },
  );

  it("refuses on a live booking whose payment was let go", async () => {
    db.booking.findUnique.mockResolvedValue(booking({ status: "CONFIRMED", paymentStatus: "VOIDED" }));
    db.voucherRedemption.findUnique.mockResolvedValue(claim());
    await expect(removeVoucherFromBooking({ bookingId: "b1", customerId: "c1" }, now)).rejects.toMatchObject({ status: 409 });
    expect(db.giftVoucher.update).not.toHaveBeenCalled();
  });

  it("lets go of the reduced pending hold first, then returns the voucher", async () => {
    db.booking.findUnique.mockResolvedValue(booking({ paymentStatus: "PENDING_AUTHORISATION", paymentIntentId: "pi_small" }));
    db.voucherRedemption.findUnique.mockResolvedValue(claim());
    await expect(removeVoucherFromBooking({ bookingId: "b1", customerId: "c1" }, now)).resolves.toEqual({ restoredMinor: 6_000 });
    expect(gateway.void).toHaveBeenCalledWith("pi_small");
  });

  it("keeps the voucher on if the reduced hold authorised meanwhile", async () => {
    db.booking.findUnique.mockResolvedValue(booking({ paymentStatus: "PENDING_AUTHORISATION", paymentIntentId: "pi_small" }));
    db.booking.updateMany.mockResolvedValue({ count: 0 });
    db.voucherRedemption.findUnique.mockResolvedValue(claim());
    await expect(removeVoucherFromBooking({ bookingId: "b1", customerId: "c1" }, now)).rejects.toMatchObject({ status: 409 });
    expect(db.giftVoucher.update).not.toHaveBeenCalled();
  });
});
