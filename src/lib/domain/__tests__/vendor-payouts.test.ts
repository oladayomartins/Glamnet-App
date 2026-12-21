import { describe, expect, it } from "vitest";
import {
  heldTooLong,
  holdbackMinor,
  payoutBlocker,
  payoutClockStart,
  payoutDueAt,
  PAYOUT_WAIT_DAYS,
  type PayoutCheckInput,
} from "../vendor-payouts";
import { vendorShareOfRefund } from "../payment-rules";

const DAY = 24 * 60 * 60_000;
const released = new Date("2026-12-01T12:00:00Z");
const afterWindow = new Date(released.getTime() + PAYOUT_WAIT_DAYS * DAY);

function input(overrides: { booking?: Partial<PayoutCheckInput["booking"]>; vendor?: Partial<PayoutCheckInput["vendor"]>; now?: Date; amountMinor?: number } = {}): PayoutCheckInput {
  return {
    booking: {
      status: "PAYMENT_RELEASED",
      settlementStatus: "CLOSED_UNCONTESTABLE",
      refundId: "",
      payoutFrozen: false,
      payoutFrozenReason: "",
      escrowReleasedAt: released,
      disputeWindowClosesAt: released,
      disputeResolvedAt: null,
      reviewTipPaidAt: null,
      ...overrides.booking,
    },
    amountMinor: overrides.amountMinor ?? 8_000,
    holdbackMinor: 0,
    vendor: {
      availableMinor: 8_000,
      pendingMinor: 0,
      payoutsEnabled: true,
      underReview: false,
      paysToCard: false,
      controlsConfirmed: true,
      ...overrides.vendor,
    },
    now: overrides.now ?? afterWindow,
  };
}

describe("when a booking's money may go to the vendor's bank", () => {
  it("waits the refund window from the last time money on the booking settled", () => {
    const tip = new Date("2026-12-03T09:00:00Z");
    expect(payoutClockStart({ escrowReleasedAt: released, disputeWindowClosesAt: released, disputeResolvedAt: null, reviewTipPaidAt: tip })).toEqual(tip);
    expect(payoutDueAt({ escrowReleasedAt: released, disputeWindowClosesAt: null, disputeResolvedAt: null, reviewTipPaidAt: null })).toEqual(afterWindow);
    expect(payoutDueAt({ escrowReleasedAt: null, disputeWindowClosesAt: null, disputeResolvedAt: null, reviewTipPaidAt: null })).toBeNull();
  });

  it("pays out a settled booking once the window has closed and the balance covers it", () => {
    expect(payoutBlocker(input())).toBeNull();
  });

  it("holds a booking still inside its refund window", () => {
    expect(payoutBlocker(input({ now: new Date(afterWindow.getTime() - 1) }))).toMatch(/refund window/);
  });

  it("holds a booking that isn't settled or is under a service dispute", () => {
    expect(payoutBlocker(input({ booking: { settlementStatus: "OPEN" } }))).toMatch(/isn't settled/);
    expect(payoutBlocker(input({ booking: { status: "DISPUTED", settlementStatus: "DISPUTED" } }))).toMatch(/isn't settled/);
  });

  it("holds a booking with an open chargeback or a refund being made", () => {
    expect(payoutBlocker(input({ booking: { payoutFrozen: true, payoutFrozenReason: "A card chargeback is open." } }))).toBe(
      "A card chargeback is open.",
    );
    expect(payoutBlocker(input({ booking: { refundId: "pending" } }))).toMatch(/refund/);
  });

  it("holds a payout the vendor's available balance doesn't cover", () => {
    expect(payoutBlocker(input({ vendor: { availableMinor: 7_999 } }))).toMatch(/available Stripe balance/);
  });

  it("holds every payout for a vendor with a negative balance, under review, or paid to a card", () => {
    expect(payoutBlocker(input({ vendor: { pendingMinor: -1 } }))).toMatch(/negative/);
    expect(payoutBlocker(input({ vendor: { underReview: true } }))).toMatch(/restricted/);
    expect(payoutBlocker(input({ vendor: { paysToCard: true } }))).toMatch(/bank account/);
    expect(payoutBlocker(input({ vendor: { payoutsEnabled: false } }))).toMatch(/can't receive/);
  });

  it("holds every payout until Stripe confirms the payout controls on the account", () => {
    expect(payoutBlocker(input({ vendor: { controlsConfirmed: false } }))).toMatch(/hasn't confirmed/);
  });

  it("alerts once money has waited 75 days", () => {
    const booking = { escrowReleasedAt: released, disputeWindowClosesAt: null, disputeResolvedAt: null, reviewTipPaidAt: null };
    expect(heldTooLong(booking, new Date(released.getTime() + 74 * DAY))).toBe(false);
    expect(heldTooLong(booking, new Date(released.getTime() + 75 * DAY))).toBe(true);
  });

  it("keeps nothing back from new vendors while the holdback is off", () => {
    expect(holdbackMinor(8_000, released, released)).toBe(0);
  });
});

describe("the vendor's share of a refund", () => {
  it("is the same share of their payout as the share of the charge refunded", () => {
    expect(vendorShareOfRefund({ refundMinor: 5_000, chargeMinor: 10_000, payoutMinor: 8_000 })).toBe(4_000);
    expect(vendorShareOfRefund({ refundMinor: 10_000, chargeMinor: 10_000, payoutMinor: 8_000 })).toBe(8_000);
    expect(vendorShareOfRefund({ refundMinor: 333, chargeMinor: 1_000, payoutMinor: 850 })).toBe(283);
  });

  it("is never more than the payout, and nothing on a zero charge or payout", () => {
    expect(vendorShareOfRefund({ refundMinor: 20_000, chargeMinor: 10_000, payoutMinor: 8_000 })).toBe(8_000);
    expect(vendorShareOfRefund({ refundMinor: 500, chargeMinor: 0, payoutMinor: 8_000 })).toBe(0);
    expect(vendorShareOfRefund({ refundMinor: 500, chargeMinor: 10_000, payoutMinor: 0 })).toBe(0);
  });
});
