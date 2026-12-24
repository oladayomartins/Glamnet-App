import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_FEE_RATES } from "@/lib/domain/fee-rates";
import { vendorShareOfFeeMinor } from "@/lib/domain/cancellation";

/**
 * A late cancellation or a no-show on a booking a gift voucher helped pay
 * for. The fee comes from the card hold first and then the voucher, never
 * more than the two together, and whatever of the voucher the fee didn't use
 * goes back on it.
 */

const db = vi.hoisted(() => {
  const db = {
    booking: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    bookingStatusEvent: { create: vi.fn(), findFirst: vi.fn() },
    bookingBroadcast: { updateMany: vi.fn() },
    notification: { create: vi.fn(), createMany: vi.fn() },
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
  authoriseSaved: vi.fn(),
  void: vi.fn(),
}));

const voidPaymentForBooking = vi.hoisted(() => vi.fn());

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/payments", () => {
  class PaymentError extends Error {}
  return { paymentGateway: () => gateway, PaymentError };
});
vi.mock("@/lib/server/fee-config", () => ({ ratesForBooking: async () => DEFAULT_FEE_RATES }));
vi.mock("@/lib/server/escrow", () => ({ voidPaymentForBooking }));
vi.mock("@/lib/server/held-payouts", () => ({ mustHoldPayout: () => false }));
vi.mock("@/lib/server/notifications", () => ({
  deliverBookingNotice: vi.fn(),
  formatAppointment: () => "Sat 10 Oct, 14:00",
}));
vi.mock("@/lib/server/email", () => ({ sendEmails: vi.fn(), sendEmail: vi.fn() }));
vi.mock("@/lib/server/booking-service", () => ({
  BookingError: class BookingError extends Error {
    constructor(message: string, readonly code: string, readonly status: number) {
      super(message);
    }
  },
}));

const { PaymentError } = await import("@/lib/server/payments");
const { cancelBooking, markNoShow } = await import("@/lib/server/cancellations");

const HOUR = 60 * 60 * 1_000;
const start = new Date("2026-10-10T14:00:00Z");

/** £100 at the vendor's own premises: £60 on a gift voucher, £40 held on the card. */
function booking(overrides: Record<string, unknown> = {}) {
  return {
    id: "b1",
    customerId: "c1",
    providerId: "p1",
    status: "CONFIRMED",
    serviceLocation: "VENDOR_PREMISES",
    bookingType: "NORMAL",
    appointmentStartAt: start,
    bookingCreatedAt: new Date(start.getTime() - 7 * 24 * HOUR),
    subtotalMinor: 9_600,
    emergencySurchargeMinor: 0,
    otherSurchargesMinor: 0,
    travelFeeMinor: 0,
    totalInvoicePriceMinor: 10_000,
    tipMinor: 0,
    discountMinor: 0,
    paymentStatus: "AUTHORISED",
    paymentIntentId: "pi_1",
    paymentMethodId: "",
    holdAttempts: 1,
    commissionBps: 1_500,
    firstDiscoveryBooking: false,
    feeConfigId: null,
    customer: { name: "Jade Doe", email: "jade@example.test", stripeCustomerId: "cus_1" },
    provider: { name: "Amara", email: "amara@example.test", stripeAccountId: "acct_v", payoutsEnabled: true, approvalStatus: "APPROVED" },
    ...overrides,
  };
}

function voucher(amountMinor = 6_000) {
  return { id: "r1", voucherId: "v1", bookingId: "b1", amountMinor, returnedMinor: 0, reversedAt: null };
}

const share = (feeMinor: number) =>
  vendorShareOfFeeMinor({
    feeMinor,
    travelInFeeMinor: 0,
    commissionBps: 1_500,
    firstDiscoveryBooking: false,
    cardFeeBps: DEFAULT_FEE_RATES.cardFeeBps,
    cardFeeFixedMinor: DEFAULT_FEE_RATES.cardFeeFixedMinor,
  });

/** What went back on the voucher, in pence. */
const restored = () =>
  db.giftVoucher.update.mock.calls.reduce((sum, [call]) => sum + call.data.balanceMinor.increment, 0);

function setUp(row: ReturnType<typeof booking>, claim: ReturnType<typeof voucher> | null) {
  db.booking.findUnique.mockResolvedValue(row);
  db.booking.findUniqueOrThrow.mockResolvedValue(row);
  db.voucherRedemption.findUnique.mockResolvedValue(claim);
}

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.booking.updateMany.mockResolvedValue({ count: 1 });
  db.voucherRedemption.updateMany.mockResolvedValue({ count: 1 });
  gateway.captureAndTransfer.mockImplementation(async (input: { payoutMinor: number }) => ({
    transferId: input.payoutMinor > 0 ? "tr_card" : "",
  }));
  gateway.transferFromBalance.mockResolvedValue({ transferId: "tr_balance" });
});

describe("a late cancellation with a gift voucher", () => {
  const tenHoursBefore = new Date(start.getTime() - 10 * HOUR);

  it("takes a fee bigger than the card hold from the card, then the voucher, and returns the rest", async () => {
    // £48 fee: £40 from the card, £8 from the voucher, £52 back on it.
    setUp(booking(), voucher());
    await cancelBooking("b1", { role: "CUSTOMER", customerId: "c1" }, { acceptedFeeMinor: 4_800 }, tenHoursBefore);

    expect(gateway.captureAndTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ paymentIntentId: "pi_1", captureMinor: 4_000, payoutMinor: 0 }),
    );
    expect(gateway.transferFromBalance).toHaveBeenCalledWith({
      bookingId: "b1",
      destinationAccountId: "acct_v",
      amountMinor: share(4_800),
    });
    expect(db.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ cancellationFeeMinor: 4_800, paymentStatus: "ESCROW_RELEASED", transferId: "tr_balance" }),
      }),
    );
    expect(db.voucherRedemption.updateMany).toHaveBeenCalledWith({
      where: { bookingId: "b1", reversedAt: null, returnedMinor: 0 },
      data: { returnedMinor: 5_200 },
    });
    expect(restored()).toBe(5_200);
    expect(voidPaymentForBooking).not.toHaveBeenCalled();
  });

  it("takes a fee the card covers from the card alone, and returns the whole voucher", async () => {
    // £30 fee: all card; the £60 voucher is not kept.
    setUp(booking({ subtotalMinor: 6_000 }), voucher());
    await cancelBooking("b1", { role: "CUSTOMER", customerId: "c1" }, {}, tenHoursBefore);

    expect(gateway.captureAndTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ captureMinor: 3_000, payoutMinor: share(3_000) }),
    );
    expect(gateway.transferFromBalance).not.toHaveBeenCalled();
    expect(db.voucherRedemption.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { reversedAt: tenHoursBefore } }),
    );
    expect(restored()).toBe(6_000);
  });

  it("returns the voucher in full when the card's part can't be taken", async () => {
    setUp(booking(), voucher());
    gateway.captureAndTransfer.mockRejectedValue(new PaymentError("card declined"));
    await cancelBooking("b1", { role: "CUSTOMER", customerId: "c1" }, {}, tenHoursBefore);

    expect(gateway.transferFromBalance).not.toHaveBeenCalled();
    expect(voidPaymentForBooking).toHaveBeenCalled();
    expect(restored()).toBe(6_000);
  });

  it("keeps the fee, and holds the vendor's share, if the payout from the balance is refused", async () => {
    setUp(booking(), voucher());
    gateway.transferFromBalance.mockRejectedValue(new PaymentError("insufficient balance"));
    await cancelBooking("b1", { role: "CUSTOMER", customerId: "c1" }, {}, tenHoursBefore);

    expect(db.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ cancellationFeeMinor: 4_800, payoutHeld: true }) }),
    );
    expect(restored()).toBe(5_200);
  });

  it("gives the whole voucher back when the vendor cancels a home visit", async () => {
    setUp(booking({ serviceLocation: "CUSTOMER_ADDRESS" }), voucher());
    await cancelBooking("b1", { role: "PROVIDER", providerId: "p1" }, { reason: "Family emergency" }, tenHoursBefore);
    expect(gateway.captureAndTransfer).not.toHaveBeenCalled();
    expect(restored()).toBe(6_000);
  });
});

describe("a no-show with a gift voucher", () => {
  const twentyMinutesIn = new Date(start.getTime() + 20 * 60 * 1_000);

  it("takes a voucher-only booking's fee from the voucher, paying the vendor from the balance", async () => {
    setUp(booking({ paymentIntentId: "" }), voucher(10_000));
    await markNoShow("b1", "p1", twentyMinutesIn);

    expect(gateway.captureAndTransfer).not.toHaveBeenCalled();
    expect(gateway.transferFromBalance).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: share(4_800) }));
    expect(db.voucherRedemption.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { returnedMinor: 5_200 } }),
    );
    expect(restored()).toBe(5_200);
  });

  it("returns the voucher in full when no fee could be collected", async () => {
    // The card part has no hold behind it, so no fee is taken at all.
    setUp(booking({ paymentIntentId: "" }), voucher());
    await markNoShow("b1", "p1", twentyMinutesIn);

    expect(gateway.transferFromBalance).not.toHaveBeenCalled();
    expect(voidPaymentForBooking).toHaveBeenCalled();
    expect(db.voucherRedemption.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { reversedAt: twentyMinutesIn } }),
    );
    expect(restored()).toBe(6_000);
  });
});
