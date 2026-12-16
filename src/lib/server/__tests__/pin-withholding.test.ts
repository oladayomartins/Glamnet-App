import { beforeEach, describe, expect, it, vi } from "vitest";

/** Admins hear about a repeat withholder once: on the incident that reaches the threshold. */

const db = vi.hoisted(() => ({
  booking: { findMany: vi.fn() },
  customer: { findUnique: vi.fn() },
  notification: { create: vi.fn() },
}));
vi.mock("@/lib/server/prisma", () => ({ prisma: db }));

const { notifyIfRepeatWithholder } = await import("@/lib/server/pin-withholding");

const booking = { id: "b9", customerId: "c1", bookingType: "NORMAL" };
const rows = (count: number, field: string) =>
  Array.from({ length: count }, (_, index) => ({ id: `b${index}`, [field]: new Date("2026-12-01T00:00:00Z"), provider: null }));

function incidents(autoReleased: number, rejected: number) {
  db.booking.findMany
    .mockResolvedValueOnce(rows(autoReleased, "pinWithheldAt"))
    .mockResolvedValueOnce(rows(rejected, "disputeResolvedAt"));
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
