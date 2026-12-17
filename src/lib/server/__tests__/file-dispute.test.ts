import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A withheld PIN alone never stops a payout: a dispute about the service
 * needs photos, must come within 2 hours of the appointment's end, and is
 * refused once the PIN has been given.
 */

const db = vi.hoisted(() => {
  const db = {
    booking: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn() },
    bookingDisputePhoto: { createMany: vi.fn() },
    bookingStatusEvent: { create: vi.fn() },
    notification: { create: vi.fn(), createMany: vi.fn() },
    $transaction: vi.fn(),
  };
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  return db;
});

vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
vi.mock("@/lib/server/payment-flow", () => ({ holdSavedCard: vi.fn() }));
vi.mock("@/lib/server/held-payouts", () => ({ mustHoldPayout: () => false }));
vi.mock("@/lib/server/payments", () => ({ paymentGateway: vi.fn(), PaymentError: class extends Error {} }));

process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT = "https://ik.imagekit.io/glamnetapp";
process.env.NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY = "public_test";

const { fileDispute } = await import("@/lib/server/escrow");

// 10:00 start, 60 minutes: scheduled end 11:00, reports close 13:00.
const job = {
  id: "b1",
  customerId: "c1",
  providerId: "p1",
  status: "COMPLETED",
  settlementStatus: "OPEN",
  appointmentStartAt: new Date("2026-12-01T10:00:00Z"),
  serviceDurationMinutes: 60,
  completionPinIssuedAt: new Date("2026-12-01T10:58:00Z"),
  escrowReleasedAt: null,
  disputeWindowClosesAt: null,
  cancellationFeeMinor: 0,
  bookingType: "NORMAL",
};
const photo = { url: "https://ik.imagekit.io/glamnetapp/glamnet/dispute-evidence/a.jpg", fileId: "f1" };
const inTime = new Date("2026-12-01T12:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation((run: (tx: typeof db) => unknown) => run(db));
  db.booking.findUnique.mockResolvedValue({ ...job });
  db.booking.updateMany.mockResolvedValue({ count: 1 });
  db.booking.findUniqueOrThrow.mockResolvedValue({ ...job, status: "DISPUTED" });
});

describe("fileDispute", () => {
  it("files a dispute with photos inside the 2-hour window", async () => {
    await fileDispute("b1", "c1", "Half the braids were left undone", [photo], inTime);
    expect(db.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "b1", status: "COMPLETED", settlementStatus: "OPEN" },
        data: expect.objectContaining({ status: "DISPUTED", settlementStatus: "DISPUTED" }),
      }),
    );
    expect(db.bookingDisputePhoto.createMany).toHaveBeenCalledWith({
      data: [{ bookingId: "b1", url: photo.url, fileId: "f1", position: 0 }],
    });
  });

  it("tells the customer and the vendor that the payment is on hold", async () => {
    await fileDispute("b1", "c1", "Half the braids were left undone", [photo], inTime);
    const sent = db.notification.createMany.mock.calls.at(-1)?.[0].data as Array<{ audience: string; providerId?: string }>;
    expect(sent.map((row) => row.audience)).toEqual(["ADMIN", "CUSTOMER", "PROVIDER"]);
    expect(sent[2].providerId).toBe("p1");
  });

  it("refuses a service dispute without photos", async () => {
    await expect(fileDispute("b1", "c1", "I didn't like it at all", [], inTime)).rejects.toMatchObject({
      status: 422,
    });
    expect(db.booking.updateMany).not.toHaveBeenCalled();
  });

  it("refuses photos that aren't in our media library", async () => {
    await expect(
      fileDispute("b1", "c1", "Half the braids were left undone", [{ url: "https://evil.example/x.jpg", fileId: "" }], inTime),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("refuses a report after the 2-hour window", async () => {
    await expect(
      fileDispute("b1", "c1", "Half the braids were left undone", [photo], new Date("2026-12-01T13:00:00Z")),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("refuses a dispute once the PIN has been given", async () => {
    db.booking.findUnique.mockResolvedValue({
      ...job,
      status: "PAYMENT_RELEASED",
      settlementStatus: "CLOSED_UNCONTESTABLE",
      escrowReleasedAt: inTime,
      disputeWindowClosesAt: inTime,
    });
    await expect(fileDispute("b1", "c1", "Half the braids were left undone", [photo], inTime)).rejects.toMatchObject({
      status: 409,
    });
  });

  it("loses to a PIN entered at the same moment", async () => {
    db.booking.updateMany.mockResolvedValue({ count: 0 });
    await expect(fileDispute("b1", "c1", "Half the braids were left undone", [photo], inTime)).rejects.toMatchObject({
      status: 409,
    });
    expect(db.bookingDisputePhoto.createMany).not.toHaveBeenCalled();
  });

  it("lets a fee be disputed without photos", async () => {
    db.booking.findUnique.mockResolvedValue({
      ...job,
      status: "NO_SHOW",
      cancellationFeeMinor: 3_000,
      escrowReleasedAt: inTime,
      disputeWindowClosesAt: new Date("2026-12-02T12:00:00Z"),
    });
    await fileDispute("b1", "c1", "I was there and the vendor wasn't", [], inTime);
    expect(db.booking.updateMany).toHaveBeenCalled();
    expect(db.bookingDisputePhoto.createMany).not.toHaveBeenCalled();
  });
});
