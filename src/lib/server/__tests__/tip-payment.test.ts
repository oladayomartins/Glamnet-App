import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A tip after the job is paid in the booking page with a Stripe
 * PaymentIntent. It is recorded only once Stripe says it's paid, only once
 * however many times it is confirmed, and a tip form left unpaid is cancelled
 * when the customer starts another, so they can never be charged twice.
 */

const db = vi.hoisted(() => ({
  booking: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
  provider: { findUnique: vi.fn() },
  bookingStatusEvent: { create: vi.fn() },
  notification: { create: vi.fn() },
}));

const gateway = vi.hoisted(() => ({
  mode: "stripe" as const,
  createPayment: vi.fn(),
  paymentState: vi.fn(),
  cancelPayment: vi.fn(),
  checkoutState: vi.fn(),
  transferTip: vi.fn(),
}));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/held-payouts", () => ({ mustHoldPayout: () => false }));
vi.mock("@/lib/server/payments", () => {
  class PaymentError extends Error {}
  return { paymentGateway: () => gateway, PaymentError };
});

const { startTip, confirmTip } = await import("@/lib/server/tips");

const booking = {
  id: "b1",
  customerId: "c1",
  providerId: "p1",
  status: "REVIEWED",
  bookingType: "NORMAL",
  reviewTipPaidAt: null as Date | null,
  reviewTipCheckoutId: "",
  reviewTipPaymentIntentId: "",
  reviewTipPendingMinor: 0,
  customer: { email: "jade@example.test" },
  provider: { name: "Amara Okafor" },
};

beforeEach(() => {
  vi.clearAllMocks();
  db.booking.findUnique.mockResolvedValue({ ...booking });
  db.booking.updateMany.mockResolvedValue({ count: 1 });
  db.booking.findMany.mockResolvedValue([]);
  db.provider.findUnique.mockResolvedValue({ approvalStatus: "APPROVED", stripeAccountId: "acct_1", payoutsEnabled: true });
  gateway.createPayment.mockResolvedValue({ paymentIntentId: "pi_tip", clientSecret: "pi_tip_secret" });
});

describe("startTip", () => {
  it("opens an in-page payment for the amount and records it as pending", async () => {
    const result = await startTip("b1", "c1", 500);

    expect(result).toEqual({ clientSecret: "pi_tip_secret", amountMinor: 500 });
    expect(gateway.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({ amountMinor: 500, receiptEmail: "jade@example.test", metadata: { tipBookingId: "b1" } }),
    );
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", reviewTipPaidAt: null },
      data: { reviewTipPaymentIntentId: "pi_tip", reviewTipCheckoutId: "", reviewTipPendingMinor: 500 },
    });
  });

  it("cancels an earlier unpaid tip form before opening a new one", async () => {
    db.booking.findUnique.mockResolvedValue({ ...booking, reviewTipPaymentIntentId: "pi_old", reviewTipPendingMinor: 1_000 });
    gateway.paymentState.mockResolvedValue({ paid: false, closed: true, paidAt: null });

    await startTip("b1", "c1", 500);

    expect(gateway.cancelPayment).toHaveBeenCalledWith("pi_old");
    expect(gateway.cancelPayment.mock.invocationCallOrder[0]).toBeLessThan(gateway.createPayment.mock.invocationCallOrder[0]);
  });

  it("records the earlier tip and refuses a second when the earlier one was paid after all", async () => {
    db.booking.findUnique.mockResolvedValue({ ...booking, reviewTipPaymentIntentId: "pi_old", reviewTipPendingMinor: 1_000 });
    gateway.paymentState.mockResolvedValue({ paid: true, closed: false, paidAt: new Date() });

    await expect(startTip("b1", "c1", 500)).rejects.toThrow("already tipped");
    expect(gateway.createPayment).not.toHaveBeenCalled();
    expect(db.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ reviewTipMinor: 1_000 }) }),
    );
  });

  it("refuses a booking that isn't the customer's, or isn't finished", async () => {
    await expect(startTip("b1", "someone-else", 500)).rejects.toThrow("Booking not found");
    db.booking.findUnique.mockResolvedValue({ ...booking, status: "CONFIRMED" });
    await expect(startTip("b1", "c1", 500)).rejects.toThrow("once the job is done");
    expect(gateway.createPayment).not.toHaveBeenCalled();
  });
});

describe("confirmTip (in-page payment)", () => {
  const pending = { ...booking, reviewTipPaymentIntentId: "pi_tip", reviewTipPendingMinor: 500 };

  it("records a paid tip against that payment and pays the vendor", async () => {
    db.booking.findUnique.mockResolvedValue({ ...pending });
    gateway.paymentState.mockResolvedValue({ paid: true, closed: false, paidAt: new Date("2026-12-09T10:00:00Z") });

    expect(await confirmTip("b1")).toBe("PAID");
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", reviewTipPaidAt: null, reviewTipPaymentIntentId: "pi_tip" },
      data: { reviewTipMinor: 500, reviewTipPendingMinor: 0, reviewTipPaidAt: new Date("2026-12-09T10:00:00Z") },
    });
    expect(db.notification.create).toHaveBeenCalledTimes(1);
    // releaseHeldTips looked for this booking's tip to transfer.
    expect(db.booking.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "b1" }) }));
  });

  it("records it once when the page and the webhook both confirm", async () => {
    db.booking.findUnique.mockResolvedValue({ ...pending });
    gateway.paymentState.mockResolvedValue({ paid: true, closed: false, paidAt: new Date() });
    db.booking.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

    await Promise.all([confirmTip("b1"), confirmTip("b1")]);

    expect(db.notification.create).toHaveBeenCalledTimes(1);
    expect(db.bookingStatusEvent.create).toHaveBeenCalledTimes(1);
  });

  it("waits while unpaid, and forgets a cancelled one", async () => {
    db.booking.findUnique.mockResolvedValue({ ...pending });
    gateway.paymentState.mockResolvedValueOnce({ paid: false, closed: false, paidAt: null });
    expect(await confirmTip("b1")).toBe("PENDING");
    expect(db.booking.updateMany).not.toHaveBeenCalled();

    gateway.paymentState.mockResolvedValueOnce({ paid: false, closed: true, paidAt: null });
    expect(await confirmTip("b1")).toBe("NONE");
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", reviewTipPaidAt: null, reviewTipPaymentIntentId: "pi_tip" },
      data: { reviewTipPaymentIntentId: "", reviewTipPendingMinor: 0 },
    });
  });

  it("still confirms a tip started on the old hosted Checkout page", async () => {
    db.booking.findUnique.mockResolvedValue({ ...booking, reviewTipCheckoutId: "cs_1", reviewTipPendingMinor: 500 });
    gateway.checkoutState.mockResolvedValue({ paid: true, expired: false, paymentIntentId: "pi_old" });

    expect(await confirmTip("b1")).toBe("PAID");
    expect(gateway.paymentState).not.toHaveBeenCalled();
  });
});
