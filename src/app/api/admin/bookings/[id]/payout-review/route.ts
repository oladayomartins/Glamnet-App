import { adminRoute } from "@/lib/api/admin-route";
import { settlePayoutReview } from "@/lib/server/admin/held-payout-review";

/**
 * POST /api/admin/bookings/:id/payout-review — settle a held payout paused
 * after a refund made in the Stripe dashboard.
 */
export const POST = adminRoute<{ id: string }>(async ({ actor, params, body }) => {
  const booking = await settlePayoutReview(actor, params.id, body);
  return {
    booking: { id: booking.id, payoutHeld: booking.payoutHeld, clawbackMinor: booking.clawbackMinor, transferId: booking.transferId },
  };
});
