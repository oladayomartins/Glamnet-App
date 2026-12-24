import { beforeEach, describe, expect, it, vi } from "vitest";

const db = { booking: { findMany: vi.fn() } };
vi.mock("@/lib/server/prisma", () => ({ prisma: db }));
const { activeAppointments } = await import("@/lib/server/active-appointments");

const now = new Date("2026-10-07T10:30:00Z");
const booking = {
  id: "b1",
  status: "IN_PROGRESS",
  paymentStatus: "AUTHORISED",
  settlementStatus: "OPEN",
  serviceLocation: "VENDOR_PREMISES",
  providerId: "p1",
  appointmentStartAt: new Date("2026-10-07T10:00:00Z"),
  reservedUntilAt: new Date("2026-10-07T11:15:00Z"),
  serviceDurationMinutes: 60,
  totalInvoicePriceMinor: 5_000,
  tipMinor: 0,
  discountMinor: 0,
  notes: "",
  addressLine: "",
  completionPin: "",
  completionPinIssuedAt: null as Date | null,
  items: [{ name: "Knotless braids" }],
  provider: { name: "Amara", slug: "amara", workspaceAddress: "18 Wilson Road", basePostcode: "S11 8RN", workspaceSector: "S11", howToFindMe: "Blue door" },
  events: [],
};
const finished = { ...booking, id: "b2", status: "COMPLETED", completionPin: "0427", completionPinIssuedAt: now };

beforeEach(() => vi.clearAllMocks());

describe("activeAppointments", () => {
  it("only ever asks for the customer's own bookings", async () => {
    db.booking.findMany.mockResolvedValue([]);
    await activeAppointments("c1", now);
    expect(db.booking.findMany.mock.calls[0][0].where.customerId).toBe("c1");
  });

  it("has no PIN until the vendor finishes, then puts that booking first", async () => {
    db.booking.findMany.mockResolvedValue([booking, finished]);
    const [first, second] = await activeAppointments("c1", now);
    expect(first).toMatchObject({ id: "b2", pin: "0427", underWay: true });
    expect(first.reportByLabel).not.toBeNull();
    expect(second).toMatchObject({ id: "b1", pin: null, reportByLabel: null });
  });

  it("gives the vendor's street address only while the payment is in place", async () => {
    db.booking.findMany.mockResolvedValue([booking, { ...booking, paymentStatus: "AUTHORISATION_FAILED" }]);
    const [paid, failed] = await activeAppointments("c1", now);
    expect(paid.place).toMatchObject({ line: "18 Wilson Road, S11 8RN", directions: "Blue door", map: true });
    expect(failed).toMatchObject({ paymentProblem: true, place: { line: "S11", directions: "", map: false } });
  });

  it("offers a client on their way the 'I'm here' step", async () => {
    const setOff = { fromStatus: "CONFIRMED", toStatus: "CLIENT_EN_ROUTE", note: "", createdAt: now };
    db.booking.findMany.mockResolvedValue([{ ...booking, status: "CONFIRMED", events: [setOff] }]);
    const [appointment] = await activeAppointments("c1", now);
    expect(appointment).toMatchObject({ underWay: false, headline: "You're on your way", actions: ["CLIENT_ARRIVED"] });
  });
});
