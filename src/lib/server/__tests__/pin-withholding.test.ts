import { beforeEach, describe, expect, it, vi } from "vitest";

/** Admins hear about a repeat withholder once: on the incident that reaches the threshold. */

const db = vi.hoisted(() => ({
  booking: { findMany: vi.fn() },
  bookingStatusEvent: { findMany: vi.fn() },
  customer: { findUnique: vi.fn() },
  notification: { create: vi.fn() },
}));
vi.mock("@/lib/server/prisma", () => ({ prisma: db }));

const { notifyIfRepeatWithholder } = await import("@/lib/server/pin-withholding");

const booking = { id: "b9", customerId: "c1", bookingType: "NORMAL" };
const at = new Date("2026-12-01T00:00:00Z");

function incidents(autoReleased: number, rejected: number) {
  db.bookingStatusEvent.findMany.mockResolvedValueOnce(
    Array.from({ length: autoReleased }, (_, index) => ({ bookingId: `a${index}`, createdAt: at, booking: { provider: null } })),
  );
  db.booking.findMany.mockResolvedValueOnce(
    Array.from({ length: rejected }, (_, index) => ({ id: `r${index}`, disputeResolvedAt: at, provider: null })),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  db.customer.findUnique.mockResolvedValue({ name: "Ada" });
});

describe("notifyIfRepeatWithholder", () => {
  it("tells admins when the third incident lands", async () => {
    incidents(2, 1);
    await notifyIfRepeatWithholder(db as never, booking);
    expect(db.notification.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ audience: "ADMIN", bookingId: "b9", title: "Client flagged: repeat PIN withholder" }),
    });
  });

  it("stays quiet below the threshold and after it has been reported", async () => {
    incidents(1, 1);
    await notifyIfRepeatWithholder(db as never, booking);
    incidents(3, 1);
    await notifyIfRepeatWithholder(db as never, booking);
    expect(db.notification.create).not.toHaveBeenCalled();
  });
});
