import { applyBps } from "@/lib/domain/pricing";
import { settle, type CommissionDecision } from "@/lib/domain/settlement";

export class BookingError extends Error {
  constructor(
    message: string,
    readonly code:
      | "EMPTY_BASKET"
      | "UNKNOWN_SERVICE"
      | "UNKNOWN_HUB"
      | "PAST_APPOINTMENT"
      | "NO_PROVIDER"
      | "ALREADY_TAKEN"
      | "NOT_INVITED"
      | "INVALID_TRANSITION"
      | "CONTENDED"
      | "NO_ADDRESS"
      | "INSURANCE_REQUIRED"
      | "NOT_FOUND",
    readonly status = 400,
  ) {
    super(message);
    this.name = "BookingError";
  }
}

/**
 * The money fields a booking stores once its commission rule is known.
 *
 * `providerEarningsMinor` stays the vendor's share *before* any tip, which is
 * what the earnings ledger has always shown; `providerPayoutMinor` is what is
 * actually transferred at release, tip included.
 */
export function settlementFields(
  price: {
    totalMinor: number;
    subtotalMinor: number;
    emergencySurchargeMinor: number;
    otherSurchargesMinor: number;
    trustFeeMinor: number;
  },
  commission: CommissionDecision,
  tipMinor = 0,
  discountMinor = 0,
) {
  const result = settle({
    totalMinor: price.totalMinor,
    commissionableMinor:
      price.subtotalMinor + price.emergencySurchargeMinor + price.otherSurchargesMinor,
    trustFeeMinor: price.trustFeeMinor,
    tipMinor,
    commission,
    discountMinor,
  });
  const tip = result.chargeMinor + result.discountMinor - price.totalMinor;
  return {
    firstDiscoveryBooking: commission.firstDiscoveryBooking,
    commissionBps: commission.commissionBps,
    tipMinor: tip,
    discountMinor: result.discountMinor,
    platformCommissionMinor: result.platformCommissionMinor,
    processingFeeMinor: result.processingFeeMinor,
    providerPayoutMinor: result.providerPayoutMinor,
    providerEarningsMinor: result.providerPayoutMinor - tip,
    providerEmergencyEarningsMinor: applyBps(
      price.emergencySurchargeMinor,
      10_000 - commission.commissionBps,
    ),
  };
}
