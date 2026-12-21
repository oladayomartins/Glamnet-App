import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Dispute rulings and admin refunds on a booking a gift voucher paid for.
 *
 * Only the card is ever held, so only the card's part is captured; the
 * vendor is then paid from GLAMNET's balance, where the voucher money sits.
 * A refund goes back the way it was paid, in proportion.
 */

const db = vi.hoisted(() => {
  const db = {
    booking: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    bookingStatusEvent: { create: vi.fn() },
    notification: { createMany: vi.fn() },
    adminAuditLog: { create: vi.fn() },
    voucherRedemption: { findUnique: vi.fn(), updateMany: vi.fn() },
    giftVoucher: { update: vi.fn() },
    $transaction: vi.fn(),
  };
  return db;
});

const gateway = vi.hoisted(() => ({
  mode: "stripe" as const,
  captureAndTransfer: vi.fn(),
  transferFromBalance: vi.fn(),
  refund: vi.fn(),
  reverseTransfer: vi.fn(),
  void: vi.fn(),
}));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/payments", () => {
  class PaymentError extends Error {}
  class HoldGoneError extends PaymentError {}
  return { paymentGateway: () => gateway, PaymentError, HoldGoneError };
});
vi.mock("@/lib/server/payment-flow", () => ({ holdSavedCard: vi.fn() }));
vi.mock("@/lib/server/held-payouts", () => ({ mustHoldPayout: () => false, releaseHeldPayouts: vi.fn() }));
vi.mock("@/lib/server/notifications", () => ({ deliverBookingNotice: vi.fn(), formatAppointment: () => "Sat 10 Oct" }));
vi.mock("@/lib/server/pin-withholding", () => ({ notifyIfRepeatWithholder: vi.fn() }));
vi.mock("@/lib/server/email", () => ({ sendEmails: vi.fn() }));

const { resolveDispute } = await import("@/lib/server/admin/disputes");
const { refundBooking } = await import("@/lib/server/admin/booking-actions");

/** £100 booking, £80 to the vendor: £60 on a gift voucher, £40 on the card. */
function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: "b1",
    customerId: "c1",
    providerId: "p1",
    status: "DISPUTED",
    settlementStatus: "DISPUTED",
    bookingType: "NORMAL",
    appointmentStartAt: new Date("2026-10-10T14:00:00Z"),
    totalInvoicePriceMinor: 10_000,
    tipMinor: 0,
    discountMinor: 0,
    providerPayoutMinor: 8_000,
    cancellationFeeMinor: 0,
    cancellationFeePayoutMinor: 0,
    paymentStatus: "AUTHORISED",
    paymentIntentId: "pi_1",
    refundedMinor: 0,
    refundId: "",
    transferId: "",
    payoutHeld: false,
    escrowReleasedAt: null,
    noShowAt: null,
    customer: { name: "Jade Doe", email: "jade@example.test" },
    provider: { id: "p1", name: "Amara", email: "amara@example.test", stripeAccountId: "acct_v", payoutsEnabled: true, approvalStatus: "APPROVED" },
    ...overrides,
  };
}

const voucherOf = (amountMinor: number) => ({ id: "r1", voucherId: "v1", bookingId: "b1", amountMinor, returnedMinor: 0, reversedAt: null });

function setUp(row: ReturnType<typeof booking>, voucherMinor: number) {
  db.booking.findUnique.mockResolvedValue(row);
  db.booking.findUniqueOrThrow.mockResolvedValue(row);
  db.voucherRedemption.findUnique.mockResolvedValue(voucherMinor > 0 ? voucherOf(voucherMinor) : null);
}

const rule = (refundMinor: number, clawbackMinor: number) =>
  resolveDispute("admin@glamnet.test", "b1", { refundMinor, clawbackMinor, note: "Reviewed the photos." });

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.booking.updateMany.mockResolvedValue({ count: 1 });
  db.voucherRedemption.updateMany.mockResolvedValue({ count: 1 });
  gateway.captureAndTransfer.mockResolvedValue({ transferId: "" });
  gateway.transferFromBalance.mockResolvedValue({ transferId: "tr_balance" });
  gateway.refund.mockResolvedValue({ refundId: "re_1" });
  gateway.reverseTransfer.mockResolvedValue({ reversalId: "trr_1" });
});

describe("a ruling before release", () => {
  it("captures only the card hold and pays the vendor from the balance", async () => {
    setUp(booking(), 6_000);
    await rule(0, 0);

    expect(gateway.captureAndTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ paymentIntentId: "pi_1", captureMinor: 4_000, payoutMinor: 0 }),
    );
    expect(gateway.transferFromBalance).toHaveBeenCalledWith({ bookingId: "b1", destinationAccountId: "acct_v", amountMinor: 8_000 });
    expect(db.giftVoucher.update).not.toHaveBeenCalled();
    expect(db.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ paymentStatus: "ESCROW_RELEASED", transferId: "tr_balance" }) }),
    );
  });

  it("splits a partial refund between card and voucher, capturing no more than the hold", async () => {
    setUp(booking(), 6_000);
    await rule(5_000, 4_000);

    // Half back: £20 off the card's £40, £30 back on the voucher.
    expect(gateway.captureAndTransfer).toHaveBeenCalledWith(expect.objectContaining({ captureMinor: 2_000, payoutMinor: 0 }));
    expect(gateway.transferFromBalance).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 4_000 }));
    expect(db.voucherRedemption.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { returnedMinor: 3_000 } }),
    );
    expect(db.giftVoucher.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { balanceMinor: { increment: 3_000 } } });
  });

  it("never tries to capture from a voucher-only booking with no card", async () => {
    setUp(booking({ paymentIntentId: "" }), 10_000);
    await rule(2_000, 2_000);

    expect(gateway.captureAndTransfer).not.toHaveBeenCalled();
    expect(gateway.void).not.toHaveBeenCalled();
    expect(gateway.transferFromBalance).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 6_000 }));
    expect(db.giftVoucher.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { balanceMinor: { increment: 2_000 } } });
  });

  it("releases the hold and returns the whole voucher on a full refund", async () => {
    setUp(booking(), 6_000);
    await rule(10_000, 8_000);

    expect(gateway.void).toHaveBeenCalledWith("pi_1");
    expect(gateway.captureAndTransfer).not.toHaveBeenCalled();
    expect(gateway.transferFromBalance).not.toHaveBeenCalled();
    expect(db.voucherRedemption.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { reversedAt: expect.any(Date) } }),
    );
    expect(db.giftVoucher.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { balanceMinor: { increment: 6_000 } } });
    expect(db.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "CANCELLED", paymentStatus: "VOIDED" }) }),
    );
  });
});

describe("a ruling after release", () => {
  const released = (overrides: Record<string, unknown> = {}) =>
    booking({ paymentStatus: "ESCROW_RELEASED", transferId: "tr_1", escrowReleasedAt: new Date(), ...overrides });

  it("refunds only the card's share through Stripe and returns the voucher's share", async () => {
    setUp(released(), 6_000);
    await rule(10_000, 8_000);

    expect(gateway.refund).toHaveBeenCalledWith({ bookingId: "b1", paymentIntentId: "pi_1", amountMinor: 4_000 });
    expect(gateway.reverseTransfer).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 8_000 }));
    expect(db.giftVoucher.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { balanceMinor: { increment: 6_000 } } });
    expect(db.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ refundedMinor: 10_000, paymentStatus: "REFUNDED" }) }),
    );
  });

  it("refunds a voucher-only booking without asking Stripe to refund a charge that doesn't exist", async () => {
    setUp(released({ paymentIntentId: "" }), 10_000);
    await rule(10_000, 8_000);
    expect(gateway.refund).not.toHaveBeenCalled();
    expect(db.giftVoucher.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { balanceMinor: { increment: 10_000 } } });
  });
});

describe("an admin refund", () => {
  const paid = (overrides: Record<string, unknown> = {}) =>
    booking({ status: "PAYMENT_RELEASED", settlementStatus: "CLOSED_UNCONTESTABLE", paymentStatus: "ESCROW_RELEASED", transferId: "tr_1", ...overrides });
  const refund = (refundMinor: number) =>
    refundBooking("admin@glamnet.test", "b1", { refundMinor, note: "Goodwill gesture." });

  it("refunds card and voucher in proportion", async () => {
    setUp(paid(), 6_000);
    await refund(5_000);

    expect(gateway.refund).toHaveBeenCalledWith({ bookingId: "b1", paymentIntentId: "pi_1", amountMinor: 2_000 });
    expect(db.voucherRedemption.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { returnedMinor: 3_000 } }),
    );
    expect(db.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ refundedMinor: 5_000, paymentStatus: "PARTIALLY_REFUNDED" }) }),
    );
  });

  it("takes back the vendor's share of a refund, so GLAMNET refunds its own cut", async () => {
    setUp(paid(), 0);
    // Half the £100 charge refunded: half the vendor's £80 comes back.
    await refund(5_000);

    expect(gateway.reverseTransfer).toHaveBeenCalledWith({ bookingId: "b1", transferId: "tr_1", amountMinor: 4_000 });
    expect(db.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ refundedMinor: 5_000, clawbackMinor: 4_000 }) }),
    );
  });

  it("works out the vendor's share itself, whatever amount the browser sends", async () => {
    setUp(paid(), 0);
    await refundBooking("admin@glamnet.test", "b1", { refundMinor: 10_000, clawbackMinor: 1, note: "Goodwill gesture." });

    expect(gateway.reverseTransfer).toHaveBeenCalledWith({ bookingId: "b1", transferId: "tr_1", amountMinor: 8_000 });
  });

  it("keeps the vendor's share back from a held payout instead of reversing a transfer", async () => {
    setUp(paid({ transferId: "", payoutHeld: true }), 0);
    await refund(2_500);

    expect(gateway.reverseTransfer).not.toHaveBeenCalled();
    expect(db.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ refundedMinor: 2_500, clawbackMinor: 2_000 }) }),
    );
  });

  it("refunds a voucher-only booking onto the voucher alone", async () => {
    setUp(paid({ paymentIntentId: "" }), 10_000);
    await refund(10_000);

    expect(gateway.refund).not.toHaveBeenCalled();
    expect(db.giftVoucher.update).toHaveBeenCalledWith({ where: { id: "v1" }, data: { balanceMinor: { increment: 10_000 } } });
    expect(db.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ refundedMinor: 10_000, paymentStatus: "REFUNDED" }) }),
    );
  });
});
