-- The fixed part of the card fee (2% + 25p), per booking, in pence.
-- Zero on existing rows, so rates already published are unchanged.
ALTER TABLE "PlatformFeeConfig" ADD COLUMN IF NOT EXISTS "cardFeeFixedMinor" INTEGER NOT NULL DEFAULT 0;
