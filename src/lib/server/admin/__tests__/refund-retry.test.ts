import { beforeEach, describe, expect, it, vi } from "vitest";

const gateway = vi.hoisted(() => ({
  mode: "live",
  refund: vi.fn(),
  reverseTransfer: vi.fn(),
  refundedSoFar: vi.fn(),
  reversedSoFar: vi.fn(),
}));
const db = vi.hoisted(() => {
  const db = {
    booking: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    bookingStatusEvent: { create: vi.fn() },
    notification: { createMany: vi.fn() },
    adminAuditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation(async (work: (tx: typeof db) => unknown) => work(db));
  return db;
});

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/payments", async (actual) => ({
  ...(await actual<typeof import("@/lib/server/payments")>()),
  paymentGateway: () => gateway,
}));
vi.mock("@/lib/server/notifications", () => ({ deliverBookingNotice: vi.fn(), formatAppointment: () => "Fri 18 Dec, 10:00" }));

const { refundBooking } = await import("@/lib/server/admin/booking-actions");
const { PaymentError } = await import("@/lib/server/payments");

const paid = {
  id: "bk_1",
  status: "REVIEWED",
  bookingType: "STANDARD",
  paymentStatus: "ESCROW_RELEASED",
  settlementStatus: "RELEASED",
  paymentIntentId: "pi_1",
  transferId: "tr_1",
  payoutHeld: false,
  refundedMinor: 0,
  clawbackMinor: 0,
  refundId: "",
  totalInvoicePriceMinor: 6_000,
  tipMinor: 0,
  discountMinor: 0,
  providerPayoutMinor: 4_800,
  cancellationFeeMinor: 0,
  cancellationFeePayoutMinor: 0,
  providerId: "prov_1",
  appointmentStartAt: new Date("2026-12-18T10:00:00Z"),
  customer: { name: "Ada Obi", email: "ada@example.com" },
  provider: { name: "Amara", email: "amara@example.com" },
};

describe("refundBooking retries", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.booking.findUnique.mockResolvedValue(paid);
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    db.booking.findUniqueOrThrow.mockResolvedValue(paid);
    gateway.refundedSoFar.mockResolvedValue(0);
    gateway.reversedSoFar.mockResolvedValue(0);
  });

  it("lets a refund Stripe refused be retried for a different amount", async () => {
    gateway.refund.mockRejectedValueOnce(new PaymentError("This charge has a pending dispute"));
    await expect(refundBooking("admin@x", "bk_1", { refundMinor: 5_000, note: "Goodwill gesture" })).rejects.toMatchObject({
      status: 502,
    });
    // The claim is released, so a second attempt isn't told someone else refunded.
    expect(db.booking.update).toHaveBeenCalledWith({ where: { id: "bk_1" }, data: { refundId: "" } });

    gateway.refund.mockResolvedValueOnce({ refundId: "re_2" });
    await refundBooking("admin@x", "bk_1", { refundMinor: 3_000, note: "Goodwill gesture" });
    expect(gateway.refund.mock.calls.map(([call]) => [call.amountMinor, call.alreadyRefundedMinor])).toEqual([
      [5_000, 0],
      [3_000, 0],
    ]);
    expect(db.booking.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ refundedMinor: 3_000, refundId: "re_2" }) }),
    );
  });

  it("won't refund on top of an earlier attempt Stripe carried out but the booking doesn't show", async () => {
    gateway.refundedSoFar.mockResolvedValue(3_000);
    await expect(refundBooking("admin@x", "bk_1", { refundMinor: 2_000, note: "Goodwill gesture" })).rejects.toMatchObject({
      status: 409,
      code: "UNRECORDED_REFUND",
    });
    expect(db.booking.updateMany).not.toHaveBeenCalled();
    expect(gateway.refund).not.toHaveBeenCalled();
  });

  it("checks the transfer too before recovering from the vendor", async () => {
    gateway.reversedSoFar.mockResolvedValue(1_000);
    await expect(
      refundBooking("admin@x", "bk_1", { refundMinor: 2_000, clawbackMinor: 1_000, note: "Goodwill gesture" }),
    ).rejects.toMatchObject({ code: "UNRECORDED_REVERSAL" });
    expect(gateway.refund).not.toHaveBeenCalled();
  });
});
