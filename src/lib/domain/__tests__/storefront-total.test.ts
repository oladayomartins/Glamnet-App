import { describe, expect, it } from "vitest";
import { storefrontEstimateMinor, storefrontTotalMinor } from "../storefront-total";

describe("storefrontEstimateMinor", () => {
  it("adds the trust fee to the menu prices", () => {
    expect(storefrontEstimateMinor({ basketMinor: 3000, trustFeeMinor: 50, travelFeeMinor: 1000, travelling: false })).toBe(3050);
  });

  it("adds the travel fee only when the vendor travels to the customer", () => {
    expect(storefrontEstimateMinor({ basketMinor: 3000, trustFeeMinor: 50, travelFeeMinor: 1000, travelling: true })).toBe(4050);
  });

  it("is nothing for an empty basket", () => {
    expect(storefrontEstimateMinor({ basketMinor: 0, trustFeeMinor: 50, travelFeeMinor: 1000, travelling: true })).toBe(0);
  });
});

describe("storefrontTotalMinor", () => {
  it("uses the server quote when it was made for the current choice", () => {
    expect(storefrontTotalMinor(3050, { chargeMinor: 3800, priceKey: "a" }, "a")).toEqual({ totalMinor: 3800, quoted: true });
  });

  it("falls back to the estimate when the quote is for an older choice", () => {
    expect(storefrontTotalMinor(3050, { chargeMinor: 3800, priceKey: "a" }, "b")).toEqual({ totalMinor: 3050, quoted: false });
  });

  it("falls back to the estimate with no time chosen", () => {
    expect(storefrontTotalMinor(3050, { chargeMinor: 3800, priceKey: "a" }, null)).toEqual({ totalMinor: 3050, quoted: false });
    expect(storefrontTotalMinor(3050, null, "a")).toEqual({ totalMinor: 3050, quoted: false });
  });
});
