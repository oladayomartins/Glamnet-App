-- Klarna holds last 28 days, card holds about seven: the booking records
-- which it has, so a far-off booking can be held with Klarna at checkout and
-- a reschedule knows how far the hold stretches.
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "holdMethod" TEXT NOT NULL DEFAULT 'card';
