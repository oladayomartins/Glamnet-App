import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A booking more than five days away saves a card to hold later, because a
 * card hold lapses after about seven days. Klarna's hold lasts 28, so within
 * 25 days the customer may instead pay with Klarna, held there and then.
 */

const db = vi.hoisted(() => ({
  booking: { findUnique: vi.fn(), update: vi.fn() },
  customer: { update: vi.fn() },
  // Taking a card now asks whether a gift voucher already covered part of
  // the booking, because that decides what the hold is for. None here.
  voucherRedemption: { findUnique: vi.fn().mockResolvedValue(null) },
}));

const gateway = vi.hoisted(() => ({
  mode: "stripe" as const,
  authorise: vi.fn(),
  ensureCustomer: vi.fn(),
  saveCard: vi.fn(),
  void: vi.fn(),
}));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/payments", () => {
  class PaymentError extends Error {}
  return { paymentGateway: () => gateway, PaymentError };
});

const { startPayment } = await import("@/lib/server/payment-flow");

const now = new Date("2026-10-01T12:00:00Z");
const inDays = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1_000);

function bookingFor(appointmentStartAt: Date, extra: Record<string, unknown> = {}) {
  return {
    id: "b1",
    customerId: "c1",
    appointmentStartAt,
    paymentStatus: "NOT_STARTED",
    paymentIntentId: "",
    setupIntentId: "",
    holdAttempts: 0,
    totalInvoicePriceMinor: 8_000,
    tipMinor: 0,
    discountMinor: 0,
    customer: { email: "jade@example.test", name: "Jade", stripeCustomerId: "cus_1" },
    provider: { name: "Amara" },
    ...extra,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  gateway.ensureCustomer.mockResolvedValue("cus_1");
  gateway.saveCard.mockResolvedValue({ setupIntentId: "seti_1", clientSecret: "seti_secret", state: "PENDING" });
  gateway.authorise.mockResolvedValue({ paymentIntentId: "pi_k", clientSecret: "pi_k_secret", state: "PENDING_AUTHORISATION" });
  gateway.void.mockResolvedValue(undefined);
});

describe("Klarna for far-off bookings", () => {
  it("saves a card by default, and says Klarna can be chosen instead", async () => {
    db.booking.findUnique.mockResolvedValue(bookingFor(inDays(12)));
    const step = await startPayment("b1", now);
    expect(step).toMatchObject({ kind: "card", mode: "setup", method: "card", klarnaAvailable: true });
    expect(gateway.authorise).not.toHaveBeenCalled();
  });

  it("holds with Klarna now when the customer chooses it", async () => {
    db.booking.findUnique.mockResolvedValue(
      bookingFor(inDays(12), { paymentStatus: "PENDING_AUTHORISATION", setupIntentId: "seti_1", holdAttempts: 1 }),
    );
    const step = await startPayment("b1", now, { method: "klarna" });
    expect(step).toMatchObject({ kind: "card", mode: "payment", method: "klarna", clientSecret: "pi_k_secret" });
    expect(gateway.authorise).toHaveBeenCalledWith(expect.objectContaining({ klarnaOnly: true, amountMinor: 8_000, attempt: 1 }));
    expect(gateway.saveCard).not.toHaveBeenCalled();
    expect(db.booking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: expect.objectContaining({ paymentIntentId: "pi_k", setupIntentId: "", holdMethod: "klarna" }),
    });
  });

  it("lets go of an unconfirmed Klarna hold when the customer goes back to a card", async () => {
    db.booking.findUnique.mockResolvedValue(
      bookingFor(inDays(12), { paymentStatus: "PENDING_AUTHORISATION", paymentIntentId: "pi_k", holdAttempts: 2 }),
    );
    const step = await startPayment("b1", now, { method: "card" });
    expect(gateway.void).toHaveBeenCalledWith("pi_k");
    expect(step).toMatchObject({ mode: "setup", method: "card" });
    expect(db.booking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: expect.objectContaining({ paymentIntentId: "", holdMethod: "card" }),
    });
  });

  it("does not offer Klarna beyond what its hold can cover", async () => {
    db.booking.findUnique.mockResolvedValue(bookingFor(inDays(30)));
    expect(await startPayment("b1", now)).toMatchObject({ klarnaAvailable: false });
    await expect(startPayment("b1", now, { method: "klarna" })).rejects.toThrow(/25 days/);
    expect(gateway.authorise).not.toHaveBeenCalled();
  });

  it("holds bookings within five days at checkout, with Klarna in the same form", async () => {
    db.booking.findUnique.mockResolvedValue(bookingFor(inDays(3)));
    const step = await startPayment("b1", now);
    expect(step).toMatchObject({ mode: "payment", method: "card", klarnaAvailable: false });
    expect(gateway.authorise).toHaveBeenCalledWith(expect.not.objectContaining({ klarnaOnly: true }));
  });
});
