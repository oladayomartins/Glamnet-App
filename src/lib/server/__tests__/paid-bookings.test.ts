import { beforeEach, describe, expect, it, vi } from "vitest";
import { PAID_BOOKING, NEVER_PAID } from "@/lib/domain/booking-payment";
import { bookingFilterWhere } from "../admin/booking-filters";

const findFirst = vi.fn();
vi.mock("@/lib/server/prisma", () => ({ prisma: { booking: { findFirst } } }));

beforeEach(() => vi.clearAllMocks());

describe("only paid bookings are on record", () => {
  it("keeps unpaid checkouts out of every admin filter except their own", () => {
    for (const filter of ["ALL", "NORMAL", "CANCELLED", "DISPUTED"] as const) {
      expect(bookingFilterWhere(filter).AND).toContainEqual(PAID_BOOKING);
    }
    expect(bookingFilterWhere("UNPAID")).toEqual(NEVER_PAID);
  });

  it("does not make someone a returning client for a checkout they never paid", async () => {
    findFirst.mockResolvedValue(null);
    const { hasPriorBooking } = await import("../escrow");
    expect(await hasPriorBooking("c1", "p1")).toBe(false);
    expect(findFirst.mock.calls[0][0].where).toMatchObject({ customerId: "c1", ...PAID_BOOKING });
  });
});
