import { describe, expect, it } from "vitest";
import {
  chargeMinorOf,
  disputedAmountsOf,
  DisputeRulingError,
  splitCardFirst,
  voucherShareOfRefund,
  disputeStageOf,
  holdCoverDays,
  holdIsDue,
  klarnaHoldAvailable,
  needsSavedCard,
  planDisputeRuling,
} from "../payment-rules";

const now = new Date("2026-10-01T12:00:00Z");
const inDays = (days: number) => new Date(now.getTime() + days * 24 * 60 * 60 * 1_000);

describe("when a card is held", () => {
  it("holds now for anything within five days", () => {
    expect(needsSavedCard(inDays(0.1), now)).toBe(false);
    expect(needsSavedCard(inDays(5), now)).toBe(false);
  });

  it("saves the card for anything further off, and holds it once due", () => {
    expect(needsSavedCard(inDays(5.01), now)).toBe(true);
    expect(needsSavedCard(inDays(40), now)).toBe(true);
    expect(holdIsDue(inDays(40), now)).toBe(false);
    expect(holdIsDue(inDays(4.9), now)).toBe(true);
  });

  it("offers a Klarna hold now for bookings past five days and within 25", () => {
    expect(klarnaHoldAvailable(inDays(4), now)).toBe(false); // held at checkout already
    expect(klarnaHoldAvailable(inDays(5.01), now)).toBe(true);
    expect(klarnaHoldAvailable(inDays(25), now)).toBe(true);
    expect(klarnaHoldAvailable(inDays(25.01), now)).toBe(false); // past Klarna's 28 days less margin
    expect(holdCoverDays("klarna")).toBe(25);
    expect(holdCoverDays("card")).toBe(5);
  });

  it("holds the invoice plus tip less promo", () => {
    expect(chargeMinorOf({ totalInvoicePriceMinor: 10_000, tipMinor: 500, discountMinor: 1_000 })).toBe(9_500);
  });
});

describe("planDisputeRuling", () => {
  const held = { stage: "HELD" as const, chargeMinor: 10_000, payoutMinor: 8_000 };
  const released = { stage: "RELEASED" as const, chargeMinor: 10_000, payoutMinor: 8_000 };

  it("siding with the vendor before release captures everything", () => {
    const plan = planDisputeRuling({ ...held, ruling: { refundMinor: 0, clawbackMinor: 0 } });
    expect(plan).toMatchObject({ captureMinor: 10_000, vendorPayMinor: 8_000, paymentStatus: "ESCROW_RELEASED", bookingStatus: "PAYMENT_RELEASED" });
  });

  it("a full refund before release lets the hold go and pays nobody", () => {
    const plan = planDisputeRuling({ ...held, ruling: { refundMinor: 10_000, clawbackMinor: 8_000 } });
    expect(plan).toMatchObject({ captureMinor: 0, vendorPayMinor: 0, paymentStatus: "VOIDED", bookingStatus: "CANCELLED", platformCostMinor: 2_000 });
  });

  it("a partial refund before release captures the rest", () => {
    const plan = planDisputeRuling({ ...held, ruling: { refundMinor: 3_000, clawbackMinor: 2_400 } });
    expect(plan).toMatchObject({ captureMinor: 7_000, vendorPayMinor: 5_600, platformCostMinor: 600 });
  });

  it("won't pay the vendor more than is captured", () => {
    expect(() => planDisputeRuling({ ...held, ruling: { refundMinor: 5_000, clawbackMinor: 0 } })).toThrow(/more than the customer is charged/);
  });

  it("after release, refunds and reverses the transfer", () => {
    const plan = planDisputeRuling({ ...released, ruling: { refundMinor: 4_000, clawbackMinor: 4_000 } });
    expect(plan).toMatchObject({ paymentStatus: "PARTIALLY_REFUNDED", vendorPayMinor: 4_000, platformCostMinor: 0, bookingStatus: "PAYMENT_RELEASED" });
    const full = planDisputeRuling({ ...released, ruling: { refundMinor: 10_000, clawbackMinor: 8_000 } });
    expect(full).toMatchObject({ paymentStatus: "REFUNDED", bookingStatus: "CANCELLED" });
  });

  it("refuses impossible amounts", () => {
    expect(() => planDisputeRuling({ ...released, ruling: { refundMinor: 10_001, clawbackMinor: 0 } })).toThrow();
    expect(() => planDisputeRuling({ ...released, ruling: { refundMinor: 0, clawbackMinor: 8_001 } })).toThrow();
    expect(() => planDisputeRuling({ ...released, ruling: { refundMinor: -1, clawbackMinor: 0 } })).toThrow();
    expect(() => planDisputeRuling({ stage: "NONE", chargeMinor: 0, payoutMinor: 0, ruling: { refundMinor: 1, clawbackMinor: 0 } })).toThrow();
  });

  it("knows where the money is", () => {
    expect(disputeStageOf("AUTHORISED")).toBe("HELD");
    expect(disputeStageOf("CARD_SAVED")).toBe("HELD");
    expect(disputeStageOf("ESCROW_RELEASED")).toBe("RELEASED");
    expect(disputeStageOf("NOT_STARTED")).toBe("NONE");
  });
});

describe("gift vouchers in fees, refunds and rulings", () => {
  const paid = {
    totalInvoicePriceMinor: 10_000,
    tipMinor: 0,
    discountMinor: 0,
    providerPayoutMinor: 8_000,
    cancellationFeeMinor: 0,
    cancellationFeePayoutMinor: 0,
  };

  it("takes an amount from the card first, then the voucher", () => {
    expect(splitCardFirst({ amountMinor: 4_800, cardMinor: 4_000, voucherMinor: 6_000 })).toEqual({
      fromCardMinor: 4_000,
      fromVoucherMinor: 800,
      voucherReturnedMinor: 5_200,
    });
    expect(splitCardFirst({ amountMinor: 99_999, cardMinor: 4_000, voucherMinor: 6_000 }).fromVoucherMinor).toBe(6_000);
  });

  it("gives a refund back to the voucher in proportion, never past what either paid", () => {
    expect(voucherShareOfRefund({ refundMinor: 5_000, chargeMinor: 10_000, voucherMinor: 6_000 })).toBe(3_000);
    expect(voucherShareOfRefund({ refundMinor: 10_000, chargeMinor: 10_000, voucherMinor: 6_000 })).toBe(6_000);
    expect(voucherShareOfRefund({ refundMinor: 1, chargeMinor: 3, voucherMinor: 1 })).toBe(0);
    expect(voucherShareOfRefund({ refundMinor: 3, chargeMinor: 3, voucherMinor: 1 })).toBe(1);
    expect(voucherShareOfRefund({ refundMinor: 5_000, chargeMinor: 10_000, voucherMinor: 0 })).toBe(0);
  });

  it("says how a disputed booking was paid", () => {
    expect(disputedAmountsOf(paid, 6_000)).toMatchObject({ chargeMinor: 10_000, cardMinor: 4_000, voucherMinor: 6_000 });
    expect(disputedAmountsOf(paid)).toMatchObject({ chargeMinor: 10_000, cardMinor: 10_000, voucherMinor: 0 });
    // A fee: the voucher's part of it is what the voucher still pays.
    const fee = { ...paid, cancellationFeeMinor: 4_800, cancellationFeePayoutMinor: 3_800 };
    expect(disputedAmountsOf(fee, 800)).toEqual({
      chargeMinor: 4_800,
      payoutMinor: 3_800,
      feeOnly: true,
      cardMinor: 4_000,
      voucherMinor: 800,
    });
  });

  it("captures only the card's part before release, and lets the vendor be paid from both", () => {
    // £100: £60 voucher, £40 card. No refund: £40 captured, the vendor's £80
    // is more than the card but not more than the customer paid.
    const plan = planDisputeRuling({
      stage: "HELD",
      chargeMinor: 10_000,
      payoutMinor: 8_000,
      voucherMinor: 6_000,
      ruling: { refundMinor: 0, clawbackMinor: 0 },
    });
    expect(plan).toMatchObject({ captureMinor: 4_000, vendorPayMinor: 8_000, voucherKeptMinor: 6_000, paymentStatus: "ESCROW_RELEASED" });
  });

  it("never captures more than the card hold on a partial refund", () => {
    const plan = planDisputeRuling({
      stage: "HELD",
      chargeMinor: 10_000,
      payoutMinor: 8_000,
      voucherMinor: 6_000,
      ruling: { refundMinor: 5_000, clawbackMinor: 4_000 },
    });
    expect(plan).toMatchObject({
      cardRefundMinor: 2_000,
      voucherRefundMinor: 3_000,
      captureMinor: 2_000,
      voucherKeptMinor: 3_000,
      vendorPayMinor: 4_000,
    });
    expect(plan.captureMinor).toBeLessThanOrEqual(4_000);
  });

  it("captures nothing from a voucher-only booking, and returns it all on a full refund", () => {
    const kept = planDisputeRuling({
      stage: "HELD",
      chargeMinor: 10_000,
      payoutMinor: 8_000,
      voucherMinor: 10_000,
      ruling: { refundMinor: 0, clawbackMinor: 0 },
    });
    expect(kept).toMatchObject({ captureMinor: 0, voucherKeptMinor: 10_000, paymentStatus: "ESCROW_RELEASED" });

    const refunded = planDisputeRuling({
      stage: "HELD",
      chargeMinor: 10_000,
      payoutMinor: 8_000,
      voucherMinor: 10_000,
      ruling: { refundMinor: 10_000, clawbackMinor: 8_000 },
    });
    expect(refunded).toMatchObject({ captureMinor: 0, voucherRefundMinor: 10_000, voucherKeptMinor: 0, paymentStatus: "VOIDED", bookingStatus: "CANCELLED" });
  });

  it("still refuses to pay the vendor more than the customer ends up paying", () => {
    expect(() =>
      planDisputeRuling({
        stage: "HELD",
        chargeMinor: 10_000,
        payoutMinor: 8_000,
        voucherMinor: 6_000,
        ruling: { refundMinor: 5_000, clawbackMinor: 0 },
      }),
    ).toThrow(DisputeRulingError);
  });

  it("refunds a released booking to card and voucher in proportion", () => {
    const plan = planDisputeRuling({
      stage: "RELEASED",
      chargeMinor: 10_000,
      payoutMinor: 8_000,
      voucherMinor: 6_000,
      ruling: { refundMinor: 10_000, clawbackMinor: 8_000 },
    });
    expect(plan).toMatchObject({ cardRefundMinor: 4_000, voucherRefundMinor: 6_000, voucherKeptMinor: 0, paymentStatus: "REFUNDED" });
  });
});
