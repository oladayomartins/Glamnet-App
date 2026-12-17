import { describe, expect, it } from "vitest";
import { bookingReference, parseBookingRef } from "../booking-reference";

const id = "cmxq7wvdv00077dspyo19ngnt";

describe("bookingReference", () => {
  it("is the end of the id, upper-cased, behind BK-", () => {
    expect(bookingReference(id)).toBe("BK-YO19NGNT");
  });
});

describe("parseBookingRef", () => {
  it("reads the reference however it's typed", () => {
    for (const typed of ["BK-YO19NGNT", "bk-yo19ngnt", "#BK-YO19NGNT", " BK YO19NGNT ", "YO19NGNT", "yo19-ngnt"]) {
      expect(parseBookingRef(typed)).toEqual({ suffix: "yo19ngnt" });
    }
  });

  it("reads a whole id or a pasted booking link", () => {
    expect(parseBookingRef(id)).toEqual({ id });
    expect(parseBookingRef(`https://glamnetapp.com/bookings/${id}?paid=1`)).toEqual({ id });
    expect(parseBookingRef(`glamnetapp.com/bookings/${id.toUpperCase()}`)).toEqual({ id });
    expect(parseBookingRef(id.slice(-16))).toEqual({ suffix: id.slice(-16) });
  });

  it("gives up on anything else rather than guess", () => {
    for (const typed of ["", "   ", "my booking on Friday", "12/12", "abc", "BK-!!", "yo19 ngnt", "https://glamnetapp.com/pro/amara"]) {
      expect(parseBookingRef(typed)).toBeNull();
    }
  });
});
