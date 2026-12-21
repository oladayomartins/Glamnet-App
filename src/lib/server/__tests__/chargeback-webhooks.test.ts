import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Chargebacks and dashboard refunds take the vendor's share back
 * (stripe-webhooks.ts): a chargeback freezes the booking's payout until it
 * closes, a lost one is recovered from the vendor, and a refund made in the
 * Stripe dashboard is recovered like one made in GLAMNET.
 */

const db = vi.hoisted(() => ({
  booking: { findFirst: vi.fn(), update: vi.fn() },
  bookingStatusEvent: { create: vi.fn() },
  notification: { create: vi.fn() },
  stripeEvent: { findUnique: vi.fn(), create: vi.fn() },
  $transaction: vi.fn(async (ops: unknown[]) => ops),
}));
const payouts = vi.hoisted(() => ({ recoverVendorShare: vi.fn(), ensurePayoutControls: vi.fn() }));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/vendor-payouts", () => payouts);
vi.mock("@/lib/server/held-payouts", () => ({ releaseHeldPayouts: vi.fn() }));
vi.mock("@/lib/server/portfolio-check", () => ({ syncPortfolioCheck: vi.fn() }));
vi.mock("@/lib/server/payment-flow", () => ({ onHoldCancelled: vi.fn(), securePayment: vi.fn() }));
vi.mock("@/lib/server/promotions", () => ({ confirmPromotion: vi.fn(), expirePromotionCheckout: vi.fn() }));
vi.mock("@/lib/server/tips", () => ({ confirmTip: vi.fn() }));

const { handleStripeEvent } = await import("../stripe-webhooks");

let seq = 0;
const send = (type: string, object: Record<string, unknown>) =>
  handleStripeEvent({ id: `evt_${(seq += 1)}`, type, data: { object } });

const paid = (overrides: Record<string, unknown> = {}) => ({
  id: "b1",
  status: "PAYMENT_RELEASED",
  settlementStatus: "CLOSED_UNCONTESTABLE",
  bookingType: "NORMAL",
  refundedMinor: 0,
  refundId: "",
  ...overrides,
});

/** Find the booking by its own payment, or by a tip's. */
function bookingFor(booking: Record<string, unknown> | null, tip = false) {
  db.booking.findFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) =>
    (tip ? "reviewTipPaymentIntentId" in where : "paymentIntentId" in where) ? booking : null,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  db.stripeEvent.findUnique.mockResolvedValue(null);
  db.stripeEvent.create.mockResolvedValue({});
});

describe("a card chargeback", () => {
  it("freezes the booking's payout the moment it opens", async () => {
    bookingFor(paid());
    await send("charge.dispute.created", { id: "dp_1", payment_intent: "pi_1", amount: 10_000, reason: "fraudulent" });

    expect(db.booking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: { payoutFrozen: true, payoutFrozenReason: "A card chargeback is open." },
    });
  });

  it("takes the vendor's share back when it is lost, then lifts the freeze", async () => {
    bookingFor(paid());
    await send("charge.dispute.closed", { id: "dp_1", payment_intent: "pi_1", amount: 10_000, status: "lost" });

    expect(payouts.recoverVendorShare).toHaveBeenCalledWith("b1", {
      lostMinor: 10_000,
      idempotencyKey: "chargeback-reversal-dp_1",
      reason: "a card chargeback was lost.",
      tip: false,
    });
    expect(db.booking.update).toHaveBeenLastCalledWith({ where: { id: "b1" }, data: { payoutFrozen: false, payoutFrozenReason: "" } });
  });

  it("takes nothing back when it is won, and lifts the freeze", async () => {
    bookingFor(paid());
    await send("charge.dispute.closed", { id: "dp_1", payment_intent: "pi_1", amount: 10_000, status: "won" });

    expect(payouts.recoverVendorShare).not.toHaveBeenCalled();
    expect(db.booking.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { payoutFrozen: false, payoutFrozenReason: "" } });
  });

  it("keeps the freeze if the vendor's share can't be taken back, so Stripe sends the event again", async () => {
    bookingFor(paid());
    payouts.recoverVendorShare.mockRejectedValueOnce(new Error("Stripe refused"));
    await expect(send("charge.dispute.closed", { id: "dp_1", payment_intent: "pi_1", amount: 10_000, status: "lost" })).rejects.toThrow();

    expect(db.booking.update).not.toHaveBeenCalled();
    expect(db.stripeEvent.create).not.toHaveBeenCalled();
  });

  it("on a tip added after the job, takes it back from the tip", async () => {
    bookingFor(paid(), true);
    await send("charge.dispute.closed", { id: "dp_2", payment_intent: "pi_tip", amount: 500, status: "lost" });

    expect(payouts.recoverVendorShare).toHaveBeenCalledWith("b1", expect.objectContaining({ lostMinor: 500, tip: true }));
  });
});

describe("a refund made in the Stripe dashboard", () => {
  it("takes the vendor's share of it back", async () => {
    bookingFor(paid());
    await send("charge.refunded", { payment_intent: "pi_1", amount_refunded: 4_000, refunded: false });

    expect(payouts.recoverVendorShare).toHaveBeenCalledWith("b1", {
      lostMinor: 4_000,
      idempotencyKey: "refund-reversal-b1-4000",
      reason: "the client was refunded £40.00.",
    });
  });

  it("takes back only the new part of a second refund", async () => {
    bookingFor(paid({ refundedMinor: 4_000, paymentStatus: "PARTIALLY_REFUNDED" }));
    await send("charge.refunded", { payment_intent: "pi_1", amount_refunded: 10_000, refunded: true });

    expect(payouts.recoverVendorShare).toHaveBeenCalledWith("b1", expect.objectContaining({ lostMinor: 6_000, idempotencyKey: "refund-reversal-b1-10000" }));
  });

  it("leaves a refund GLAMNET made itself to the code that made it", async () => {
    bookingFor(paid({ refundId: "pending" }));
    await send("charge.refunded", { payment_intent: "pi_1", amount_refunded: 4_000, refunded: false });
    bookingFor(paid({ status: "DISPUTED", settlementStatus: "DISPUTED" }));
    await send("charge.refunded", { payment_intent: "pi_1", amount_refunded: 4_000, refunded: false });

    expect(payouts.recoverVendorShare).not.toHaveBeenCalled();
  });
});
