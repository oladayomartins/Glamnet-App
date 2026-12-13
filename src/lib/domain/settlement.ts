import { applyBps } from "./pricing";
import { DEFAULT_FEE_RATES, type FeeRates } from "./fee-rates";

/**
 * The dual-commission payout protocol (Open Marketplace Directory §D), as
 * amended by the GLAMNET policy (§4.2).
 *
 *   Rule A — the direct link. The client came through the vendor's own
 *   /pro/:slug link, or has booked this vendor before. No marketplace
 *   commission.
 *
 *   Rule B — the discovery matrix. A new client found the vendor through
 *   GLAMNET's own marketplace (the directory or the emergency broadcast).
 *   The new-client discovery fee is taken from the service work. It is 0%
 *   during the introductory launch period; the policy lets it rise to at
 *   most 20%, on 30 days' notice to vendors. Only the first booking between
 *   a client and a vendor can be Rule B — every later booking defaults to
 *   Rule A, whatever route it came by.
 *
 *   Under both rules the payment processing allocation (2%, plus a fixed
 *   amount per booking when one is set) is taken from what the vendor is paid
 *   (the charge less the customer booking fee): at 2% + 25p, on a £100
 *   service the vendor receives £97.75. Travel and tips are passed on, less
 *   that same 2%.
 *
 * All money is integer pence, and every function here is pure so the split is
 * testable without a payment provider.
 *
 * The rates themselves are an admin setting — see fee-rates.ts. The constants
 * below are only the defaults.
 */

export type BookingSource = "BROADCAST" | "MARKETPLACE" | "DIRECT_LINK";

export const BOOKING_SOURCES: readonly BookingSource[] = [
  "BROADCAST",
  "MARKETPLACE",
  "DIRECT_LINK",
];

/**
 * The client-paid trust fee for a booking. A client who arrives through the
 * vendor's own link was brought by the vendor, not by GLAMNET, so they pay
 * none; marketplace and emergency bookings pay the standard fee.
 */
export function trustFeeFor(source: BookingSource, rates: FeeRates = DEFAULT_FEE_RATES): number {
  return source === "DIRECT_LINK" ? rates.directTrustFeeMinor : rates.trustFeeMinor;
}

/** Rule B by default: the acquisition commission on a first discovery booking. */
export const DISCOVERY_COMMISSION_BPS = DEFAULT_FEE_RATES.discoveryCommissionBps;

/** Rule A by default: no marketplace commission. */
export const DIRECT_COMMISSION_BPS = DEFAULT_FEE_RATES.repeatCommissionBps;

/** The payment processing allocation taken from the vendor's payout, under both rules. */
export const CARD_PROCESSING_FEE_BPS = DEFAULT_FEE_RATES.cardFeeBps;

export interface CommissionDecision {
  rule: "A" | "B";
  /** The spec's `first_discovery_booking` flag. */
  firstDiscoveryBooking: boolean;
  commissionBps: number;
  /** Payment processing allocation taken from the vendor (default 2%). */
  cardFeeBps?: number;
  /** Its fixed part, once per booking. Pence (default none). */
  cardFeeFixedMinor?: number;
}

/**
 * Which rule applies to a booking.
 *
 * `hasPriorBooking` means this customer already has a real booking (accepted
 * or later, not cancelled) with this vendor — they are no longer a new client
 * the marketplace acquired.
 */
export function decideCommission(
  input: {
    source: BookingSource;
    hasPriorBooking: boolean;
  },
  rates: FeeRates = DEFAULT_FEE_RATES,
): CommissionDecision {
  const discovery = input.source !== "DIRECT_LINK" && !input.hasPriorBooking;
  return discovery
    ? {
        rule: "B",
        firstDiscoveryBooking: true,
        commissionBps: rates.discoveryCommissionBps,
        cardFeeBps: rates.cardFeeBps,
        cardFeeFixedMinor: rates.cardFeeFixedMinor,
      }
    : {
        rule: "A",
        firstDiscoveryBooking: false,
        commissionBps: rates.repeatCommissionBps,
        cardFeeBps: rates.cardFeeBps,
        cardFeeFixedMinor: rates.cardFeeFixedMinor,
      };
}

export interface SettlementInput {
  /** The invoice total the customer is charged, before any tip. */
  totalMinor: number;
  /** Services + add-ons + emergency and other surcharges: the work itself. */
  commissionableMinor: number;
  /** The platform's fixed trust fee. Never paid out. */
  trustFeeMinor: number;
  tipMinor: number;
  commission: CommissionDecision;
  /**
   * A GLAMNET-funded promo discount off the charge. Clamped to the platform's
   * own share of the booking (trust fee + commission + card fee), so the
   * vendor's payout never moves and never exceeds what the card is charged —
   * the transfer is tied to the charge and cannot be larger than it.
   */
  discountMinor?: number;
}

export interface Settlement {
  /** What the card is charged: total plus tip, less any promo discount. */
  chargeMinor: number;
  /** The promo discount actually given, after clamping. */
  discountMinor: number;
  platformCommissionMinor: number;
  processingFeeMinor: number;
  /** Transferred to the vendor's connected account at escrow release. */
  providerPayoutMinor: number;
  /** Kept by the platform: trust fee + commission + processing fee. */
  platformRetainedMinor: number;
}

/** Split one booking's money between the vendor and the platform. */
export function settle(input: SettlementInput): Settlement {
  const tipMinor = Math.max(0, Math.round(input.tipMinor));
  // Everything the vendor is owed is worked out on the undiscounted charge, so
  // a promo is invisible in their payout.
  const fullChargeMinor = input.totalMinor + tipMinor;

  const platformCommissionMinor = applyBps(
    input.commissionableMinor,
    input.commission.commissionBps,
  );
  // The allocation (2% + any fixed part) is on the vendor's side of the
  // charge — the booking fee is the platform's and is never passed to them.
  // The fixed part is once per booking, and never more than the vendor's side.
  const vendorSideMinor = Math.max(0, fullChargeMinor - input.trustFeeMinor);
  const processingFeeMinor = Math.min(
    vendorSideMinor,
    applyBps(vendorSideMinor, input.commission.cardFeeBps ?? CARD_PROCESSING_FEE_BPS) +
      Math.max(0, input.commission.cardFeeFixedMinor ?? 0),
  );

  const providerPayoutMinor = Math.max(
    0,
    fullChargeMinor -
      input.trustFeeMinor -
      platformCommissionMinor -
      processingFeeMinor,
  );

  const platformShareMinor = fullChargeMinor - providerPayoutMinor;
  const discountMinor = Math.min(
    platformShareMinor,
    Math.max(0, Math.round(input.discountMinor ?? 0)),
  );
  const chargeMinor = fullChargeMinor - discountMinor;

  return {
    chargeMinor,
    discountMinor,
    platformCommissionMinor,
    processingFeeMinor,
    providerPayoutMinor,
    platformRetainedMinor: chargeMinor - providerPayoutMinor,
  };
}

/**
 * The most a GLAMNET-funded discount can be on a booking: everything the
 * platform would keep from it.
 */
export function platformShareMinor(input: Omit<SettlementInput, "discountMinor">): number {
  return settle(input).platformRetainedMinor;
}

/** Tips are bounded so a slip of the thumb cannot authorise £9,999. */
export const MAX_TIP_MINOR = 50_000;
