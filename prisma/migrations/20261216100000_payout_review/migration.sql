-- A refund made in the Stripe dashboard on a booking whose vendor payout is
-- still held now pauses that payout for an admin to decide how much the
-- vendor bears, instead of paying it out in full later.
ALTER TABLE "Booking" ADD COLUMN "payoutReviewNote" TEXT NOT NULL DEFAULT '';
