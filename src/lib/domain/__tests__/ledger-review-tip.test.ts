import { describe, expect, it } from "vitest";
import { ledgerRowFor, type LedgerBooking } from "@/lib/domain/ledger";

const job: LedgerBooking = {
  id: "b1",
  status: "REVIEWED",
  bookingType: "NORMAL",
  source: "STOREFRONT",
  appointmentStartAt: new Date("2026-12-01T10:00:00Z"),
  escrowReleasedAt: new Date("2026-12-01T12:00:00Z"),
  services: ["Braids"],
  clientName: "Ada Lovelace",
  totalInvoicePriceMinor: 6_000,
  tipMinor: 0,
  platformCommissionMinor: 0,
  processingFeeMinor: 100,
  trustFeeMinor: 200,
  providerPayoutMinor: 5_700,
  providerEmergencyEarningsMinor: 0,
  cancellationFeeMinor: 0,
  cancellationFeePayoutMinor: 0,
  clawbackMinor: 0,
};

describe("a tip added with the review", () => {
  it("shows in the vendor's tip and payout, passed on in full", () => {
    const row = ledgerRowFor({ ...job, reviewTipMinor: 1_000 })!;
    expect(row.tipMinor).toBe(1_000);
    expect(row.payoutMinor).toBe(6_700);
    expect(row.netMinor).toBe(6_700);
    // price + tip − commission − card fee − booking fee = payout
    expect(row.priceMinor + row.tipMinor - row.commissionMinor - row.cardFeeMinor - row.bookingFeeMinor).toBe(row.payoutMinor);
  });

  it("changes nothing when there isn't one", () => {
    const row = ledgerRowFor(job)!;
    expect(row.tipMinor).toBe(0);
    expect(row.payoutMinor).toBe(5_700);
  });
});
