import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ booking: { findMany: vi.fn() } }));
vi.mock("@/lib/server/prisma", () => ({ prisma: db }));

const { resolveBookingRef, isSendersBooking } = await import("@/lib/server/booking-reference");

const ada = { email: "ada@example.com", appUserId: "u-ada" };
const party = (email: string, appUserId: string | null = null) => ({ email, appUserId });

describe("resolveBookingRef", () => {
  beforeEach(() => vi.clearAllMocks());

  it("doesn't touch the database for text that can't be a booking", async () => {
    expect(await resolveBookingRef("the one on Friday", ada)).toBeNull();
    expect(db.booking.findMany).not.toHaveBeenCalled();
  });

  it("looks a whole id or link up exactly", async () => {
    db.booking.findMany.mockResolvedValue([{ id: "cmxq7wvdv00077dspyo19ngnt", customer: party("x@example.com"), provider: null }]);
    expect(await resolveBookingRef("https://glamnetapp.com/bookings/cmxq7wvdv00077dspyo19ngnt", ada)).toBe(
      "cmxq7wvdv00077dspyo19ngnt",
    );
    expect(db.booking.findMany.mock.calls[0][0].where).toEqual({ id: "cmxq7wvdv00077dspyo19ngnt" });
  });

  it("matches nothing when no booking ends that way", async () => {
    db.booking.findMany.mockResolvedValue([]);
    expect(await resolveBookingRef("BK-ZZZZZZZZ", ada)).toBeNull();
  });

  it("prefers the sender's own booking when a short reference matches more than one", async () => {
    db.booking.findMany.mockResolvedValue([
      { id: "a-yo19ngnt", customer: party("someone@example.com"), provider: null },
      { id: "b-yo19ngnt", customer: party("other@example.com"), provider: party("vendor@example.com", "u-ada") },
    ]);
    expect(await resolveBookingRef("BK-YO19NGNT", ada)).toBe("b-yo19ngnt");
  });

  it("won't guess between other people's bookings", async () => {
    db.booking.findMany.mockResolvedValue([
      { id: "a-yo19ngnt", customer: party("someone@example.com"), provider: null },
      { id: "b-yo19ngnt", customer: party("other@example.com"), provider: null },
    ]);
    expect(await resolveBookingRef("BK-YO19NGNT", ada)).toBeNull();
  });

  it("still finds a single match that isn't the sender's (the inbox flags it)", async () => {
    db.booking.findMany.mockResolvedValue([{ id: "a-yo19ngnt", customer: party("someone@example.com"), provider: null }]);
    expect(await resolveBookingRef("yo19ngnt", ada)).toBe("a-yo19ngnt");
  });
});

describe("isSendersBooking", () => {
  it("knows the sender by account or by email, any case", () => {
    expect(isSendersBooking({ customer: party("ADA@example.com"), provider: null }, { email: "ada@example.com", appUserId: null })).toBe(true);
    expect(isSendersBooking({ customer: party("x@example.com"), provider: party("v@example.com", "u-ada") }, ada)).toBe(true);
    expect(isSendersBooking({ customer: party("x@example.com"), provider: null }, ada)).toBe(false);
    expect(isSendersBooking({ customer: party("x@example.com", null), provider: null }, { email: "y@example.com", appUserId: null })).toBe(false);
  });
});
