import { describe, expect, it } from "vitest";
import { decideCommission, settle, trustFeeFor } from "../settlement";
import { DEFAULT_FEE_RATES } from "../fee-rates";

/** A post-launch discovery fee, to exercise Rule B with a real commission. */
const WITH_DISCOVERY_FEE = { ...DEFAULT_FEE_RATES, discoveryCommissionBps: 2_000 };

describe("decideCommission (dual-commission protocol)", () => {
  it("Rule A: a direct link is never commissioned", () => {
    expect(
      decideCommission({ source: "DIRECT_LINK", hasPriorBooking: false }),
    ).toEqual({ rule: "A", firstDiscoveryBooking: false, commissionBps: 0, cardFeeBps: 200, cardFeeFixedMinor: 0 });
  });

  it("Rule B: a new client from the marketplace is a first discovery booking", () => {
    for (const source of ["MARKETPLACE", "BROADCAST"] as const) {
      expect(decideCommission({ source, hasPriorBooking: false })).toEqual({
        rule: "B",
        firstDiscoveryBooking: true,
        commissionBps: 0,
        cardFeeBps: 200,
        cardFeeFixedMinor: 0,
      });
    }
  });

  it("every booking after the first defaults to Rule A", () => {
    expect(
      decideCommission({ source: "MARKETPLACE", hasPriorBooking: true }).rule,
    ).toBe("A");
  });
});

describe("settle", () => {
  // £100 of services + £5 travel + £0.50 trust fee = £105.50, plus a £10 tip.
  const base = {
    totalMinor: 10_550,
    commissionableMinor: 10_000,
    trustFeeMinor: 50,
    tipMinor: 1_000,
  };

  it("Rule A: 0% commission, 2% processing on everything but the booking fee", () => {
    const result = settle({
      ...base,
      commission: decideCommission({ source: "DIRECT_LINK", hasPriorBooking: false }),
    });
    expect(result.chargeMinor).toBe(11_550);
    expect(result.platformCommissionMinor).toBe(0);
    expect(result.processingFeeMinor).toBe(230);
    expect(result.providerPayoutMinor).toBe(11_550 - 50 - 230);
  });

  it("launch rates: a new marketplace client also costs 0% commission, less the 2%", () => {
    const result = settle({
      ...base,
      commission: decideCommission({ source: "MARKETPLACE", hasPriorBooking: false }),
    });
    expect(result.platformCommissionMinor).toBe(0);
    expect(result.processingFeeMinor).toBe(230);
    expect(result.providerPayoutMinor).toBe(11_500 - 230);
  });

  it("the policy's example: £100 service, £2.00 allocation, vendor receives £98.00", () => {
    const result = settle({
      totalMinor: 10_050,
      commissionableMinor: 10_000,
      trustFeeMinor: 50,
      tipMinor: 0,
      commission: decideCommission({ source: "MARKETPLACE", hasPriorBooking: false }),
    });
    expect(result.chargeMinor).toBe(10_050);
    expect(result.processingFeeMinor).toBe(200);
    expect(result.providerPayoutMinor).toBe(9_800);
  });

  it("Rule B with a discovery fee: commission on the work, 2% on the vendor's side", () => {
    const result = settle({
      ...base,
      commission: decideCommission({ source: "MARKETPLACE", hasPriorBooking: false }, WITH_DISCOVERY_FEE),
    });
    expect(result.platformCommissionMinor).toBe(2_000);
    expect(result.processingFeeMinor).toBe(230);
    // 11,500 (work + travel + tip) − 2,000 commission − 230 processing.
    expect(result.providerPayoutMinor).toBe(9_270);
  });

  it("always balances: payout + platform share = charge", () => {
    for (const source of ["MARKETPLACE", "DIRECT_LINK"] as const) {
      const result = settle({
        ...base,
        commission: decideCommission({ source, hasPriorBooking: false }),
      });
      expect(result.providerPayoutMinor + result.platformRetainedMinor).toBe(
        result.chargeMinor,
      );
    }
  });

  it("ignores a negative tip", () => {
    const result = settle({
      ...base,
      tipMinor: -500,
      commission: decideCommission({ source: "MARKETPLACE", hasPriorBooking: false }),
    });
    expect(result.chargeMinor).toBe(10_550);
  });
});

describe("trustFeeFor", () => {
  it("charges no trust fee on a direct-link booking", () => {
    expect(trustFeeFor("DIRECT_LINK")).toBe(0);
  });

  it("charges the standard £0.50 on marketplace and emergency bookings", () => {
    expect(trustFeeFor("MARKETPLACE")).toBe(50);
    expect(trustFeeFor("BROADCAST")).toBe(50);
  });

  it("leaves a direct-link vendor's payout unchanged apart from the card fee on 50p", () => {
    const commission = decideCommission({ source: "DIRECT_LINK", hasPriorBooking: false });
    const result = settle({ totalMinor: 10_000, commissionableMinor: 10_000, trustFeeMinor: 0, tipMinor: 0, commission });
    expect(result.chargeMinor).toBe(10_000);
    expect(result.providerPayoutMinor).toBe(10_000 - 200);
  });
});
