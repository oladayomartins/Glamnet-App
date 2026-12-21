import { adminRoute } from "@/lib/api/admin-route";
import { overrideVendorPayout } from "@/lib/server/admin/booking-actions";

/**
 * POST /api/admin/bookings/:id/payout — pay out what a booking owes its
 * vendor now, without the pre-payout checks. Recorded with who and why.
 */
export const POST = adminRoute<{ id: string }>(async ({ actor, params, body }) => {
  const outcome = await overrideVendorPayout(actor, params.id, body);
  return { payout: outcome };
});
