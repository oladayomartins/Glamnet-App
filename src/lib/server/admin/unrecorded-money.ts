import type { PaymentGateway } from "../payments";
import { formatMoney } from "@/lib/domain/pricing";
import { AdminError } from "./core";

/**
 * Refuse to send a refund or reversal while Stripe shows more already moved
 * than the booking records.
 *
 * That gap means an earlier attempt went through though its reply was lost
 * (a timeout), or someone refunded in the Stripe dashboard. Each refund step
 * has its own idempotency key, so a retry for a different amount would be a
 * new refund: without this check it would pay the customer twice. Stripe's
 * charge.refunded webhook records the refund on the booking within moments,
 * after which the admin can see the real figure and decide.
 */
export async function assertNothingUnrecorded(
  gateway: PaymentGateway,
  booking: { paymentIntentId: string; refundedMinor: number; transferId: string | null; clawbackMinor: number },
  moving: { refund: boolean; reversal: boolean },
): Promise<void> {
  if (moving.refund && booking.paymentIntentId) {
    const refunded = await gateway.refundedSoFar(booking.paymentIntentId);
    if (refunded !== null && refunded > booking.refundedMinor) {
      throw new AdminError(
        `Stripe already shows ${formatMoney(refunded)} refunded on this payment, but the booking records ${formatMoney(booking.refundedMinor)}. ` +
          "An earlier attempt probably went through. Reload in a minute to see it recorded before refunding any more.",
        409,
        "UNRECORDED_REFUND",
      );
    }
  }
  if (moving.reversal && booking.transferId) {
    const reversed = await gateway.reversedSoFar(booking.transferId);
    if (reversed !== null && reversed > booking.clawbackMinor) {
      throw new AdminError(
        `Stripe already shows ${formatMoney(reversed)} taken back from the vendor's transfer, but the booking records ${formatMoney(booking.clawbackMinor)}. ` +
          "An earlier attempt probably went through. Check the transfer in Stripe before recovering any more.",
        409,
        "UNRECORDED_REVERSAL",
      );
    }
  }
}
