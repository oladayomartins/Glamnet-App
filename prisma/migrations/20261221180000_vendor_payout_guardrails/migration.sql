-- Stripe Connect payout guardrails: manual payouts per booking, chargeback
-- freezes, and alerts.

ALTER TABLE "Provider" ADD COLUMN "payoutControlsAt" TIMESTAMP(3);
ALTER TABLE "Provider" ADD COLUMN "negativeBalanceAlertedAt" TIMESTAMP(3);

ALTER TABLE "Booking" ADD COLUMN "payoutFrozen" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Booking" ADD COLUMN "payoutFrozenReason" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Booking" ADD COLUMN "payoutHoldReason" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Booking" ADD COLUMN "vendorPaidOutMinor" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Booking" ADD COLUMN "vendorPayoutSettledAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN "payoutAgeAlertedAt" TIMESTAMP(3);

CREATE INDEX "Booking_vendorPayoutSettledAt_idx" ON "Booking"("vendorPayoutSettledAt");

CREATE TABLE "VendorPayout" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "stripePayoutId" TEXT NOT NULL DEFAULT '',
    "failureReason" TEXT NOT NULL DEFAULT '',
    "approvedBy" TEXT NOT NULL DEFAULT '',
    "approvalNote" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "VendorPayout_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VendorPayout_bookingId_sequence_key" ON "VendorPayout"("bookingId", "sequence");
CREATE INDEX "VendorPayout_status_createdAt_idx" ON "VendorPayout"("status", "createdAt");
CREATE INDEX "VendorPayout_providerId_createdAt_idx" ON "VendorPayout"("providerId", "createdAt");

ALTER TABLE "VendorPayout" ADD CONSTRAINT "VendorPayout_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
