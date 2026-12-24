import { describe, expect, it } from "vitest";
import { vendorPaymentState } from "../booking-payment";

describe("vendorPaymentState", () => {
  it("only holds the time while a new checkout is unpaid", () => {
    expect(vendorPaymentState({ status: "ACCEPTED", paymentStatus: "PENDING_AUTHORISATION" })).toBe("HELD");
    expect(vendorPaymentState({ status: "ACCEPTED", paymentStatus: "NOT_STARTED" })).toBe("HELD");
  });

  it("counts a booking once the card is held or saved", () => {
    expect(vendorPaymentState({ status: "CONFIRMED", paymentStatus: "AUTHORISED" })).toBe("OK");
    expect(vendorPaymentState({ status: "CONFIRMED", paymentStatus: "CARD_SAVED" })).toBe("OK");
    expect(vendorPaymentState({ status: "PAYMENT_RELEASED", paymentStatus: "CAPTURED" })).toBe("OK");
  });

  it("flags a confirmed booking whose card later failed, also while they re-enter it", () => {
    expect(vendorPaymentState({ status: "CONFIRMED", paymentStatus: "AUTHORISATION_FAILED" })).toBe("PROBLEM");
    expect(vendorPaymentState({ status: "CONFIRMED", paymentStatus: "PENDING_AUTHORISATION" })).toBe("PROBLEM");
    expect(vendorPaymentState({ status: "COMPLETED", paymentStatus: "AUTHORISATION_FAILED" })).toBe("PROBLEM");
  });
});
