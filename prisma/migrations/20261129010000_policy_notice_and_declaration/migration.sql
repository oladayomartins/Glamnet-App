-- GLAMNET policy follow-ups.
--   §4.2  fee rises that cost vendors more take effect only after 30 days'
--         notice: each rate row gets the moment it starts applying.
--   §2    the vendor declaration is recorded, with the version accepted.
ALTER TABLE "PlatformFeeConfig" ADD COLUMN IF NOT EXISTS "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "PlatformFeeConfig" ADD COLUMN IF NOT EXISTS "vendorsNotifiedAt" TIMESTAMP(3);
-- Every rate published so far applied from the moment it was published.
UPDATE "PlatformFeeConfig" SET "effectiveFrom" = "createdAt";
CREATE INDEX IF NOT EXISTS "PlatformFeeConfig_effectiveFrom_idx" ON "PlatformFeeConfig"("effectiveFrom");

ALTER TABLE "Provider" ADD COLUMN IF NOT EXISTS "declarationAcceptedAt" TIMESTAMP(3);
ALTER TABLE "Provider" ADD COLUMN IF NOT EXISTS "declarationVersion" TEXT NOT NULL DEFAULT '';
