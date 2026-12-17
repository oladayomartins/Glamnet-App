import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Releasing a payment claims the booking before any money moves, so a second
 * PIN, the automatic release or a dispute raised at the same moment can never
 * be overwritten — and a failed capture hands the job back untouched.
 */

const db = vi.hoisted(() => {
  const db = {
    booking: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
    provider: { findUniqueOrThrow: vi.fn() },
    bookingStatusEvent: { create: vi.fn() },
    notification: { create: vi.fn(), createMany: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  return db;
});

const gateway = vi.hoisted(() => ({ mode: "stripe", captureAndTransfer: vi.fn() }));

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
const holdGoneAtRelease = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/payment-flow", () => ({ holdSavedCard: vi.fn(), holdGoneAtRelease }));
const forgetForeignAccount = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/held-payouts", () => ({ mustHoldPayout: () => false, forgetForeignAccount }));
vi.mock("@/lib/server/payments", () => {
  class PaymentError extends Error {}
  class TransferAfterCaptureError extends PaymentError {}
  class HoldGoneError extends PaymentError {}
  return {
    paymentGateway: () => gateway,
    PaymentError,
    TransferAfterCaptureError,
    HoldGoneError,
    isUnknownAccountError: (error: unknown) => error instanceof PaymentError && /no such destination/i.test(String((error as Error).message)),
  };
});

const { releaseWithPin, finishInterruptedReleases, autoReleaseUnclaimedPayouts } = await import("@/lib/server/escrow");
const { PaymentError, TransferAfterCaptureError, HoldGoneError } = await import("@/lib/server/payments");

const booking = {
  id: "b1",
  providerId: "p1",
  status: "COMPLETED",
  settlementStatus: "OPEN",
  completionPin: "4821",
  paymentStatus: "AUTHORISED",
  paymentIntentId: "pi_1",
  providerPayoutMinor: 5_000,
  bookingType: "NORMAL",
};

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.booking.findUnique.mockResolvedValue({ ...booking });
  db.booking.update.mockResolvedValue({ ...booking });
  db.provider.findUniqueOrThrow.mockResolvedValue({ id: "p1", stripeAccountId: "acct_1" });
  gateway.captureAndTransfer.mockResolvedValue({ transferId: "tr_1" });
});

describe("releaseWithPin", () => {
  it("claims the booking before capturing, and never rewrites its status afterwards", async () => {
    db.booking.updateMany.mockResolvedValue({ count: 1 });

    await releaseWithPin("b1", "p1", "4821");

    const claim = db.booking.updateMany.mock.calls.find(([args]) => args.data.status === "PAYMENT_RELEASED");
    expect(claim?.[0].where).toMatchObject({ id: "b1", status: "COMPLETED", completionPin: "4821" });
    expect(claim?.[0].data.completionPin).toBe("");
    // Giving the PIN is final: the booking closes as it releases.
    expect(claim?.[0].data.settlementStatus).toBe("CLOSED_UNCONTESTABLE");
    expect(db.booking.updateMany.mock.invocationCallOrder.at(-1)!).toBeLessThan(
      gateway.captureAndTransfer.mock.invocationCallOrder[0],
    );
    // The final write records the money only: a dispute raised during the
    // capture keeps the booking DISPUTED.
    expect(db.booking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: { paymentStatus: "ESCROW_RELEASED", transferId: "tr_1", payoutHeld: false },
    });
  });

  it("does not touch the money when it loses the claim", async () => {
    db.booking.updateMany
      .mockResolvedValueOnce({ count: 1 }) // the attempt reservation
      .mockResolvedValueOnce({ count: 0 }); // the claim: a dispute or another release got there first

    await expect(releaseWithPin("b1", "p1", "4821")).rejects.toMatchObject({ status: 409 });
    expect(gateway.captureAndTransfer).not.toHaveBeenCalled();
    expect(db.booking.update).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ paymentStatus: "ESCROW_RELEASED" }) }));
  });

  it("hands the job back, PIN and all, when the capture fails", async () => {
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    gateway.captureAndTransfer.mockRejectedValue(new PaymentError("card declined"));

    await expect(releaseWithPin("b1", "p1", "4821")).rejects.toMatchObject({ status: 502 });

    const rollback = db.booking.updateMany.mock.calls.at(-1)![0];
    expect(rollback.where).toMatchObject({ id: "b1", status: "PAYMENT_RELEASED", transferId: "" });
    expect(rollback.data).toMatchObject({ status: "COMPLETED", completionPin: "4821", escrowReleasedAt: null });
  });
});

describe("releaseWithPin after a capture whose transfer was refused", () => {
  it("keeps the release and holds the vendor's share instead of rolling back", async () => {
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    gateway.captureAndTransfer.mockRejectedValue(new TransferAfterCaptureError("account restricted"));

    await releaseWithPin("b1", "p1", "4821").catch(() => undefined);

    const rollbacks = db.booking.updateMany.mock.calls.filter((call) => call[0]?.data?.status === "COMPLETED");
    expect(rollbacks).toHaveLength(0);
    expect(db.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ paymentStatus: "ESCROW_RELEASED", payoutHeld: true }) }),
    );
  });
});

describe("releasing to a vendor account Stripe doesn't recognise", () => {
  it("still charges the client, keeps the vendor's share held and asks them to relink", async () => {
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    gateway.captureAndTransfer
      .mockRejectedValueOnce(new PaymentError("No such destination: 'acct_1'"))
      .mockResolvedValueOnce({ transferId: "" });

    await releaseWithPin("b1", "p1", "4821");

    expect(gateway.captureAndTransfer).toHaveBeenNthCalledWith(2, expect.objectContaining({ payoutMinor: 0 }));
    expect(forgetForeignAccount).toHaveBeenCalledWith("p1", "acct_1");
    expect(db.booking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: { paymentStatus: "ESCROW_RELEASED", transferId: "", payoutHeld: true },
    });
  });
});

describe("a card hold that has expired by release time", () => {
  it("hands the PIN job back, asks the client for a card, and tells the vendor why", async () => {
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    gateway.captureAndTransfer.mockRejectedValueOnce(new HoldGoneError("gone"));

    await expect(releaseWithPin("b1", "p1", "4821")).rejects.toMatchObject({
      status: 402,
      message: expect.stringMatching(/hold expired/),
    });

    const rollback = db.booking.updateMany.mock.calls.at(-1)![0];
    expect(rollback.data).toMatchObject({ status: "COMPLETED", completionPin: "4821" });
    expect(holdGoneAtRelease).toHaveBeenCalledWith("b1");
  });

  it("makes the automatic release wait for the new card rather than fail every hour", async () => {
    const due = { ...booking, appointmentStartAt: new Date("2026-12-01T10:00:00Z"), appointmentEndAt: new Date("2026-12-01T11:00:00Z") };
    db.booking.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([due]);
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    gateway.captureAndTransfer.mockRejectedValueOnce(new HoldGoneError("gone"));

    const result = await autoReleaseUnclaimedPayouts(new Date("2026-12-16T12:00:00Z"));

    expect(result).toEqual({ released: 0, failed: 1 });
    expect(holdGoneAtRelease).toHaveBeenCalledWith("b1");
    expect(db.booking.updateMany.mock.calls.at(-1)![0].data).toMatchObject({ status: "COMPLETED", settlementStatus: "OPEN" });
  });

  it("puts an interrupted release back to waiting for payment", async () => {
    db.booking.findMany.mockResolvedValue([{ ...booking, status: "PAYMENT_RELEASED" }]);
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    gateway.captureAndTransfer.mockRejectedValueOnce(new HoldGoneError("gone"));

    await expect(finishInterruptedReleases(new Date("2026-12-16T12:00:00Z"))).resolves.toBe(0);

    expect(db.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "COMPLETED", settlementStatus: "OPEN" }) }),
    );
    expect(holdGoneAtRelease).toHaveBeenCalledWith("b1");
  });
});

describe("finishInterruptedReleases", () => {
  it("captures a claim that never recorded its money, and only such claims", async () => {
    db.booking.findMany.mockResolvedValue([{ ...booking, status: "PAYMENT_RELEASED" }]);
    db.booking.updateMany.mockResolvedValue({ count: 1 });

    await expect(finishInterruptedReleases(new Date("2026-12-09T12:00:00Z"))).resolves.toBe(1);

    expect(db.booking.findMany.mock.calls[0][0].where).toMatchObject({
      paymentStatus: "AUTHORISED",
      transferId: "",
      status: { in: ["PAYMENT_RELEASED", "REVIEWED"] },
    });
    expect(db.booking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", paymentStatus: "AUTHORISED", transferId: "" },
      data: { paymentStatus: "ESCROW_RELEASED", transferId: "tr_1", payoutHeld: false },
    });
  });
});
