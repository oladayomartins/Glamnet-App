-- Photos a customer attaches to a service dispute. A dispute about the work
-- now needs at least one, so a withheld PIN alone never stops a payout.
CREATE TABLE IF NOT EXISTS "BookingDisputePhoto" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "fileId" TEXT NOT NULL DEFAULT '',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingDisputePhoto_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BookingDisputePhoto_bookingId_idx" ON "BookingDisputePhoto"("bookingId");

DO $$ BEGIN
  ALTER TABLE "BookingDisputePhoto" ADD CONSTRAINT "BookingDisputePhoto_bookingId_fkey"
    FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
