-- Gift vouchers: money paid to GLAMNET now and spent on a booking later.
--
-- A new table only. Nothing here touches Booking, whose DDL times out against
-- the live site (see 20261216040000_pin_withheld, withdrawn for that reason).

-- CreateTable
CREATE TABLE "GiftVoucher" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "balanceMinor" INTEGER NOT NULL,
    "recipientName" TEXT NOT NULL,
    "recipientEmail" TEXT NOT NULL,
    "purchaserName" TEXT NOT NULL,
    "purchaserEmail" TEXT NOT NULL,
    "message" TEXT NOT NULL DEFAULT '',
    "paidAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "checkoutSessionId" TEXT NOT NULL DEFAULT '',
    "paymentIntentId" TEXT NOT NULL DEFAULT '',
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GiftVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GiftVoucher_code_key" ON "GiftVoucher"("code");

-- CreateIndex
CREATE INDEX "GiftVoucher_purchaserEmail_idx" ON "GiftVoucher"("purchaserEmail");

-- CreateIndex
CREATE INDEX "GiftVoucher_recipientEmail_idx" ON "GiftVoucher"("recipientEmail");

-- CreateIndex
CREATE INDEX "GiftVoucher_paidAt_expiresAt_idx" ON "GiftVoucher"("paidAt", "expiresAt");
