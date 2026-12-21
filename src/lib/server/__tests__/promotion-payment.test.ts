import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Promotions are paid in the page with a Stripe PaymentIntent. The slot is
 * held while the vendor pays; a payment that lands inside the hold books it,
 * one that lands after is refunded rather than squeezed in over the slot
 * count, and backing out cancels the payment so it can't be made later.
 */

const db = vi.hoisted(() => {
  const db = {
    provider: { findUnique: vi.fn() },
    promotionProduct: { findUnique: vi.fn() },
    promotion: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  return db;
});

const gateway = vi.hoisted(() => ({
  mode: "stripe" as "stripe" | "simulated",
  createPayment: vi.fn(),
  paymentState: vi.fn(),
  cancelPayment: vi.fn(),
  refundPayment: vi.fn(),
  checkoutState: vi.fn(),
}));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/payments", () => ({ paymentGateway: () => gateway }));

const { startPromotionCheckout, confirmPromotion, abandonPromotionCheckout } = await import("@/lib/server/promotions");

const now = new Date("2026-12-09T12:00:00Z");
const holdEnds = new Date("2026-12-09T12:40:00Z");

const pending = {
  id: "promo1",
  providerId: "p1",
  status: "PENDING",
  amountMinor: 2_500,
  holdExpiresAt: holdEnds,
  checkoutSessionId: "",
  paymentIntentId: "pi_1",
  note: "Top of search",
};

beforeEach(() => {
  vi.clearAllMocks();
  gateway.mode = "stripe";
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.promotion.updateMany.mockResolvedValue({ count: 1 });
  db.promotion.findUnique.mockResolvedValue({ ...pending });
  db.promotion.findFirst.mockResolvedValue({ ...pending });
});

describe("startPromotionCheckout", () => {
  it("holds the slot, then opens an in-page payment and hands back its client secret", async () => {
    db.provider.findUnique.mockResolvedValue({
      id: "p1",
      name: "Amara",
      email: "amara@example.test",
      approvalStatus: "APPROVED",
      onboardedAt: new Date("2026-11-01T00:00:00Z"),
      portfolioCheckedAt: null,
      slug: "amara",
      isAcceptingWork: true,
      hub: { city: "Sheffield" },
    });
    db.promotionProduct.findUnique.mockResolvedValue({
      key: "SEARCH_TOP",
      isActive: true,
      slots: 3,
      name: "Top of search",
      price7Minor: 2_500,
      price14Minor: 4_500,
      price30Minor: 9_000,
    });
    db.promotion.findMany.mockResolvedValue([]);
    db.promotion.create.mockImplementation(({ data }) => Promise.resolve({ id: "promo1", ...data }));
    gateway.createPayment.mockResolvedValue({ paymentIntentId: "pi_1", clientSecret: "pi_1_secret" });

    const result = await startPromotionCheckout({ providerId: "p1", productKey: "SEARCH_TOP", days: 7, now });

    expect(db.promotion.create.mock.invocationCallOrder[0]).toBeLessThan(gateway.createPayment.mock.invocationCallOrder[0]);
    expect(gateway.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: "promotion-promo1",
        amountMinor: result.amountMinor,
        receiptEmail: "amara@example.test",
        metadata: { promotionId: "promo1", providerId: "p1" },
      }),
    );
    expect(db.promotion.update).toHaveBeenCalledWith({ where: { id: "promo1" }, data: { paymentIntentId: "pi_1" } });
    expect(result).toMatchObject({ promotionId: "promo1", clientSecret: "pi_1_secret" });
  });
});

describe("confirmPromotion (in-page payment)", () => {
  it("books the slot when the payment lands inside the hold", async () => {
    gateway.paymentState.mockResolvedValue({ paid: true, closed: false, paidAt: new Date("2026-12-09T12:05:00Z") });

    expect(await confirmPromotion("promo1")).toBe("PAID");
    expect(db.promotion.updateMany).toHaveBeenCalledWith({
      where: { id: "promo1", status: "PENDING" },
      data: expect.objectContaining({ status: "PAID", holdExpiresAt: null }),
    });
    expect(gateway.refundPayment).not.toHaveBeenCalled();
  });

  it("refunds a payment that lands after the hold ran out, rather than going over the slot count", async () => {
    gateway.paymentState.mockResolvedValue({ paid: true, closed: false, paidAt: new Date("2026-12-09T12:41:00Z") });

    expect(await confirmPromotion("promo1")).toBe("REFUNDED");
    const claim = db.promotion.updateMany.mock.calls[0][0];
    expect(claim.where).toEqual({ id: "promo1", status: "PENDING" });
    expect(claim.data.status).toBe("REFUNDED");
    // The product name stays first: it is what the vendor's list shows.
    expect(claim.data.note.startsWith("Top of search — ")).toBe(true);
    expect(gateway.refundPayment).toHaveBeenCalledWith({
      reference: "promotion-promo1-late",
      paymentIntentId: "pi_1",
      amountMinor: 2_500,
    });
  });

  it("refunds once when the page and the webhook both confirm a late payment", async () => {
    gateway.paymentState.mockResolvedValue({ paid: true, closed: false, paidAt: new Date("2026-12-09T12:41:00Z") });
    db.promotion.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });

    await Promise.all([confirmPromotion("promo1"), confirmPromotion("promo1")]);

    expect(gateway.refundPayment).toHaveBeenCalledTimes(1);
  });

  it("puts a late payment back to pending if the refund fails, so the next confirm retries it", async () => {
    gateway.paymentState.mockResolvedValue({ paid: true, closed: false, paidAt: new Date("2026-12-09T12:41:00Z") });
    gateway.refundPayment.mockRejectedValue(new Error("Stripe is down"));

    await expect(confirmPromotion("promo1")).rejects.toThrow("Stripe is down");
    expect(db.promotion.updateMany).toHaveBeenLastCalledWith({
      where: { id: "promo1", status: "REFUNDED" },
      data: { status: "PENDING", paidAt: null },
    });
  });

  it("waits while the payment is unfinished, and expires one that was cancelled", async () => {
    gateway.paymentState.mockResolvedValueOnce({ paid: false, closed: false, paidAt: null });
    expect(await confirmPromotion("promo1")).toBe("PENDING");
    expect(db.promotion.updateMany).not.toHaveBeenCalled();

    gateway.paymentState.mockResolvedValueOnce({ paid: false, closed: true, paidAt: null });
    expect(await confirmPromotion("promo1")).toBe("EXPIRED");
    expect(db.promotion.updateMany.mock.calls[0][0].data.status).toBe("EXPIRED");
  });

  it("still confirms a purchase opened on the old hosted Checkout page", async () => {
    db.promotion.findUnique.mockResolvedValue({ ...pending, checkoutSessionId: "cs_1", paymentIntentId: "" });
    gateway.checkoutState.mockResolvedValue({ paid: true, expired: false, paymentIntentId: "pi_old" });

    expect(await confirmPromotion("promo1")).toBe("PAID");
    expect(gateway.paymentState).not.toHaveBeenCalled();
  });
});

describe("abandonPromotionCheckout", () => {
  it("cancels the payment so it can't be made later, and releases the slot", async () => {
    gateway.paymentState.mockResolvedValue({ paid: false, closed: true, paidAt: null });

    expect(await abandonPromotionCheckout("p1", "promo1")).toBe("CANCELLED");
    expect(gateway.cancelPayment).toHaveBeenCalledWith("pi_1");
    expect(db.promotion.updateMany).toHaveBeenLastCalledWith({
      where: { id: "promo1", providerId: "p1", status: "PENDING" },
      data: expect.objectContaining({ status: "EXPIRED" }),
    });
  });

  it("books it instead when the payment went through just before the vendor backed out", async () => {
    gateway.paymentState.mockResolvedValue({ paid: true, closed: false, paidAt: new Date("2026-12-09T12:05:00Z") });

    expect(await abandonPromotionCheckout("p1", "promo1")).toBe("PAID");
    expect(db.promotion.updateMany.mock.calls.map(([args]) => args.data.status)).toEqual(["PAID"]);
  });
});
