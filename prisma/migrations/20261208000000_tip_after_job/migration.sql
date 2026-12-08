-- The tip moves from checkout to the review, after the job: its own card
-- payment, transferred to the vendor in full.
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "reviewTipMinor" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "reviewTipPendingMinor" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "reviewTipCheckoutId" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "reviewTipPaymentIntentId" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "reviewTipTransferId" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "reviewTipPaidAt" TIMESTAMP(3);
