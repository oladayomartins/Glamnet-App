import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The request-to-many flow (send to several vendors, first to accept wins)
 * is retired: every booking is made with one chosen vendor. A request left
 * over from it can't take a card, and one whose card is secured anyway ends
 * with its hold released instead of going out to vendors.
 */

const db = vi.hoisted(() => {
  const db = {
    booking: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    bookingStatusEvent: { create: vi.fn() },
    bookingBroadcast: { updateMany: vi.fn(), createMany: vi.fn() },
    notification: { create: vi.fn(), createMany: vi.fn() },
    voucherRedemption: { findUnique: vi.fn().mockResolvedValue(null) },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  return db;
});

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

const { endLeftoverRequests, securePayment, startPayment } = await import("@/lib/server/payment-flow");

const now = new Date("2026-10-01T12:00:00Z");

function legacyRequest(extra: Record<string, unknown> = {}) {
  return {
    id: "b1",
    customerId: "c1",
    providerId: null,
    status: "REQUESTED",
    source: "BROADCAST",
    bookingType: "NORMAL",
    appointmentStartAt: new Date("2026-10-02T12:00:00Z"),
    paymentStatus: "PENDING_AUTHORISATION",
    paymentIntentId: "pi_1",
    setupIntentId: "",
    holdAttempts: 1,
    totalInvoicePriceMinor: 8_000,
    tipMinor: 0,
    discountMinor: 0,
    customer: { email: "jade@example.test", name: "Jade", stripeCustomerId: "cus_1" },
    provider: null,
    ...extra,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.booking.updateMany.mockResolvedValue({ count: 1 });
  gateway.void.mockResolvedValue(undefined);
});

describe("leftover request-to-many bookings", () => {
  it("can't start a card payment", async () => {
    db.booking.findUnique.mockResolvedValue(legacyRequest({ paymentStatus: "NOT_STARTED", paymentIntentId: "" }));
    await expect(startPayment("b1", now)).rejects.toThrow(/one vendor you choose/);
    expect(gateway.authorise).not.toHaveBeenCalled();
    expect(gateway.saveCard).not.toHaveBeenCalled();
  });

  it("ends with the hold released when its card is secured, and is never sent to vendors", async () => {
    const secured = legacyRequest({ paymentStatus: "AUTHORISED" });
    db.booking.findUniqueOrThrow.mockResolvedValue(secured);
    db.booking.findUnique.mockResolvedValue({ ...secured, status: "EXPIRED", paymentStatus: "VOIDED" });

    const result = await securePayment("b1", { paymentStatus: "AUTHORISED" }, now);

    expect(db.bookingBroadcast.createMany).not.toHaveBeenCalled();
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", status: "REQUESTED" },
      data: { status: "EXPIRED" },
    });
    expect(db.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ audience: "CUSTOMER", title: "Please choose a vendor" }),
    });
    expect(gateway.void).toHaveBeenCalledWith("pi_1");
    expect(result.status).toBe("EXPIRED");
  });

  it("still confirms a booking made with a chosen vendor", async () => {
    const booking = legacyRequest({
      status: "ACCEPTED",
      source: "MARKETPLACE",
      providerId: "p1",
      paymentStatus: "AUTHORISED",
    });
    db.booking.findUniqueOrThrow.mockResolvedValueOnce(booking).mockResolvedValueOnce({ ...booking, status: "CONFIRMED" });
    // The confirmation emails read the booking again and are not under test
    // here; their failure is logged and swallowed, so keep the log quiet.
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const result = await securePayment("b1", { paymentStatus: "AUTHORISED" }, now);

    expect(db.booking.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { status: "CONFIRMED" } });
    expect(gateway.void).not.toHaveBeenCalled();
    expect(result.status).toBe("CONFIRMED");
  });
});

describe("endLeftoverRequests", () => {
  it("ends every leftover request straight away, without waiting for invitations to lapse", async () => {
    db.booking.findMany.mockResolvedValue([
      legacyRequest({ id: "b1", status: "BROADCAST", paymentStatus: "AUTHORISED", paymentIntentId: "pi_1" }),
      legacyRequest({ id: "b2", status: "REQUESTED", paymentStatus: "NOT_STARTED", paymentIntentId: "" }),
    ]);

    expect(await endLeftoverRequests()).toBe(2);

    expect(db.booking.findMany).toHaveBeenCalledWith({
      where: { status: { in: ["REQUESTED", "BROADCAST"] }, providerId: null },
      take: 200,
    });
    expect(db.booking.updateMany).toHaveBeenCalledWith({ where: { id: "b1", status: "BROADCAST" }, data: { status: "EXPIRED" } });
    expect(db.booking.updateMany).toHaveBeenCalledWith({ where: { id: "b2", status: "REQUESTED" }, data: { status: "EXPIRED" } });
    expect(db.bookingBroadcast.updateMany).toHaveBeenCalledWith({
      where: { bookingId: "b1", status: "PENDING" },
      data: { status: "EXPIRED" },
    });
    // The held card is released; the unpaid one had nothing to release.
    expect(gateway.void).toHaveBeenCalledTimes(1);
    expect(gateway.void).toHaveBeenCalledWith("pi_1");
  });

  it("looks at one booking when given its id, and counts only what it ended", async () => {
    db.booking.findMany.mockResolvedValue([legacyRequest({ status: "BROADCAST" })]);
    // Another run got there first.
    db.booking.updateMany.mockResolvedValue({ count: 0 });

    expect(await endLeftoverRequests("b1")).toBe(0);
    expect(db.booking.findMany).toHaveBeenCalledWith({
      where: { id: "b1", status: { in: ["REQUESTED", "BROADCAST"] }, providerId: null },
      take: 200,
    });
    expect(gateway.void).not.toHaveBeenCalled();
  });
});
