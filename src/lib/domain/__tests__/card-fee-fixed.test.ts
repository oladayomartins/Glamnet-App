import { describe, expect, it } from "vitest";
import { cardFeeLabel, costsVendorsMore, DEFAULT_FEE_RATES, feeChangeWords, feeRatesProblem, type FeeRates } from "../fee-rates";
import { decideCommission, settle, trustFeeFor } from "../settlement";
import { vendorShareOfFeeMinor } from "../cancellation";

/** The rates once 2% + 25p is published. */
const rates: FeeRates = { ...DEFAULT_FEE_RATES, cardFeeFixedMinor: 25 };

function booking(serviceMinor: number, source: "MARKETPLACE" | "DIRECT_LINK" = "MARKETPLACE") {
  const trust = trustFeeFor(rates);
  return settle({
    totalMinor: serviceMinor + trust,
    commissionableMinor: serviceMinor,
    trustFeeMinor: trust,
    tipMinor: 0,
    commission: decideCommission({ source, hasPriorBooking: false }, rates),
  });
}

describe("card fee: 2% + 25p per booking", () => {
  it("takes 2% + 25p from the vendor on a £20 service; the customer pays only the 50p booking fee", () => {
    const result = booking(2_000);
    expect(result.chargeMinor).toBe(2_050);
    expect(result.processingFeeMinor).toBe(40 + 25);
    expect(result.providerPayoutMinor).toBe(2_000 - 65);
  });

  it("applies at every price, not just under £30", () => {
    expect(booking(10_000).processingFeeMinor).toBe(200 + 25);
    expect(booking(10_000).providerPayoutMinor).toBe(9_775);
    expect(booking(3_000).processingFeeMinor).toBe(60 + 25);
  });

  it("applies on the vendor's own link too, where the customer pays the same booking fee", () => {
    const result = booking(2_000, "DIRECT_LINK");
    expect(result.chargeMinor).toBe(2_050);
    expect(result.processingFeeMinor).toBe(65);
  });

  it("is charged once per booking, however many services are in it", () => {
    // Three services totalling £60 are one booking and one card payment.
    expect(booking(6_000).processingFeeMinor).toBe(120 + 25);
  });

  it("never takes more than the vendor's side of the charge", () => {
    expect(booking(10).providerPayoutMinor).toBe(0);
    expect(booking(10).processingFeeMinor).toBe(10);
  });

  it("leaves bookings made under the old rates as they were", () => {
    const old = settle({
      totalMinor: 2_050,
      commissionableMinor: 2_000,
      trustFeeMinor: 50,
      tipMinor: 0,
      commission: decideCommission({ source: "MARKETPLACE", hasPriorBooking: false }),
    });
    expect(old.processingFeeMinor).toBe(40);
  });

  it("takes the fixed part from a cancellation fee the vendor shares too", () => {
    expect(
      vendorShareOfFeeMinor({ feeMinor: 1_000, travelInFeeMinor: 0, commissionBps: 0, firstDiscoveryBooking: false, cardFeeBps: 200, cardFeeFixedMinor: 25 }),
    ).toBe(1_000 - 20 - 25);
  });

  it("counts as a rise vendors must get 30 days' notice of", () => {
    expect(costsVendorsMore(DEFAULT_FEE_RATES, rates)).toBe(true);
    expect(costsVendorsMore(rates, DEFAULT_FEE_RATES)).toBe(false);
  });

  it("is labelled the way vendors read it", () => {
    expect(cardFeeLabel(DEFAULT_FEE_RATES)).toBe("2%");
    expect(cardFeeLabel(rates)).toBe("2% + 25p");
    expect(cardFeeLabel({ cardFeeBps: 150, cardFeeFixedMinor: 120 })).toBe("1.5% + £1.20");
  });

  it("describes a scheduled change as one card fee, and says nothing when nothing moves", () => {
    expect(feeChangeWords(DEFAULT_FEE_RATES, rates)).toEqual([
      "the Payment Processing Allocation changes from 2% to 2% + 25p per booking",
    ]);
    expect(feeChangeWords(rates, rates)).toEqual([]);
    expect(feeChangeWords(rates, { ...rates, discoveryCommissionBps: 1_000 })).toEqual([
      "the new-client commission changes from 0% to 10%",
    ]);
  });

  it("caps the fixed part at £5", () => {
    expect(feeRatesProblem(rates)).toBeNull();
    expect(feeRatesProblem({ ...rates, cardFeeFixedMinor: 501 })).toMatch(/at most £5.00/);
  });
});
