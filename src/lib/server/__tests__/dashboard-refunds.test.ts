import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => {
  const db = {
    booking: { findFirst: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    bookingStatusEvent: { create: vi.fn() },
    notification: { create: vi.fn() },
    stripeEvent: { findUnique: vi.fn(), create: vi.fn() },
    adminAuditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  };
  // Array form (webhook) and callback form (admin action).
  db.$transaction.mockImplementation(async (work: unknown) =>
    typeof work === "function" ? (work as (tx: typeof db) => unknown)(db) : Promise.all(work as unknown[]),
  );
  return db;
});
const release = vi.hoisted(() => vi.fn());

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/held-payouts", async (actual) => ({
  ...(await actual<typeof import("@/lib/server/held-payouts")>()),
  releaseHeldPayouts: release,
}));
vi.mock("@/lib/server/payment-flow", () => ({ onHoldCancelled: vi.fn(), securePayment: vi.fn() }));
vi.mock("@/lib/server/promotions", () => ({ confirmPromotion: vi.fn(), expirePromotionCheckout: vi.fn() }));
vi.mock("@/lib/server/tips", () => ({ confirmTip: vi.fn() }));

const { handleStripeEvent } = await import("@/lib/server/stripe-webhooks");
const { settlePayoutReview } = await import("@/lib/server/admin/held-payout-review");

const held = {
  id: "bk_1",
  status: "REVIEWED",
  bookingType: "STANDARD",
  providerId: "prov_1",
  paymentIntentId: "pi_1",
  settlementStatus: "RELEASED",
  paymentStatus: "ESCROW_RELEASED",
  payoutHeld: true,
  payoutReviewNote: "",
  transferId: "",
  refundId: "",
  refundedMinor: 0,
  clawbackMinor: 0,
  totalInvoicePriceMinor: 6_000,
  tipMinor: 0,
  discountMinor: 0,
  providerPayoutMinor: 4_800,
  cancellationFeeMinor: 0,
  cancellationFeePayoutMinor: 0,
};

const refundEvent = (amount: number) => ({
  id: `evt_${Math.random()}`,
  type: "charge.refunded",
  data: { object: { payment_intent: "pi_1", amount_refunded: amount, refunded: amount >= 6_000 } },
});

beforeEach(() => {
  vi.clearAllMocks();
  db.stripeEvent.findUnique.mockResolvedValue(null);
  db.stripeEvent.create.mockResolvedValue({});
});

describe("a refund made in the Stripe dashboard", () => {
  it("pauses a payout that is still held, and tells the team", async () => {
    db.booking.findFirst.mockResolvedValue(held);
    await handleStripeEvent(refundEvent(2_000));
    const update = db.booking.update.mock.calls[0][0];
    expect(update.data).toMatchObject({ refundedMinor: 2_000, paymentStatus: "PARTIALLY_REFUNDED" });
    expect(update.data.payoutReviewNote).toContain("£20.00 was refunded in the Stripe dashboard");
    expect(update.data.payoutReviewNote).toContain("£48.00");
    expect(db.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ audience: "ADMIN", title: "Held payout paused after a Stripe refund" }),
    });
  });

  it("leaves a payout already sent alone, but tells the team GLAMNET covered it", async () => {
    db.booking.findFirst.mockResolvedValue({ ...held, payoutHeld: false, transferId: "tr_1" });
    await handleStripeEvent(refundEvent(2_000));
    expect(db.booking.update.mock.calls[0][0].data.payoutReviewNote).toBeUndefined();
    expect(db.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ title: "Refund made in Stripe after the vendor was paid", body: expect.stringContaining("tr_1") }),
    });
  });

  it("ignores the vendor side of the app's own refunds still in flight", async () => {
    for (const inFlight of [{ refundId: "pending" }, { settlementStatus: "DISPUTED" }]) {
      vi.clearAllMocks();
      db.stripeEvent.findUnique.mockResolvedValue(null);
      db.booking.findFirst.mockResolvedValue({ ...held, ...inFlight });
      await handleStripeEvent(refundEvent(2_000));
      expect(db.booking.update.mock.calls[0][0].data).toMatchObject({ refundedMinor: 2_000 });
      expect(db.booking.update.mock.calls[0][0].data.payoutReviewNote).toBeUndefined();
      expect(db.notification.create).not.toHaveBeenCalled();
    }
  });

  it("changes nothing for a refund already recorded", async () => {
    db.booking.findFirst.mockResolvedValue({ ...held, refundedMinor: 2_000 });
    await handleStripeEvent(refundEvent(2_000));
    expect(db.booking.update).not.toHaveBeenCalled();
  });
});

describe("settlePayoutReview", () => {
  const paused = { ...held, refundedMinor: 2_000, payoutReviewNote: "£20.00 was refunded in the Stripe dashboard…" };

  beforeEach(() => {
    db.booking.findUnique.mockResolvedValue(paused);
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    db.booking.findUniqueOrThrow.mockResolvedValue(paused);
    release.mockResolvedValue({ released: 1, totalMinor: 3_300, failed: 0 });
  });

  it("takes the chosen share off the held payout, clears the pause and releases it", async () => {
    await settlePayoutReview("admin@x", "bk_1", { clawbackMinor: 1_500, note: "Vendor was late" });
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "bk_1", payoutHeld: true, payoutReviewNote: { not: "" }, clawbackMinor: 0 },
      data: { payoutReviewNote: "", clawbackMinor: 1_500 },
    });
    expect(db.notification.create).toHaveBeenCalledWith({ data: expect.objectContaining({ audience: "PROVIDER" }) });
    expect(release).toHaveBeenCalledWith("prov_1");
  });

  it("lets GLAMNET cover it all, without telling the vendor of a deduction", async () => {
    await settlePayoutReview("admin@x", "bk_1", { clawbackMinor: 0, note: "Goodwill on our side" });
    expect(db.booking.updateMany.mock.calls[0][0].data).toEqual({ payoutReviewNote: "", clawbackMinor: 0 });
    expect(db.notification.create).not.toHaveBeenCalled();
  });

  it("won't take off more than was refunded", async () => {
    await expect(settlePayoutReview("admin@x", "bk_1", { clawbackMinor: 2_500, note: "Vendor was late" })).rejects.toMatchObject({
      status: 422,
    });
    expect(db.booking.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a booking that isn't waiting for a decision", async () => {
    db.booking.findUnique.mockResolvedValue({ ...paused, payoutReviewNote: "" });
    await expect(settlePayoutReview("admin@x", "bk_1", { clawbackMinor: 0, note: "Goodwill on our side" })).rejects.toThrow(
      "isn't waiting",
    );
  });
});
