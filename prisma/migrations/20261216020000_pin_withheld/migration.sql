-- Marks a payment that released itself because the client never gave their
-- PIN, so clients who do it repeatedly can be flagged to admins.
ALTER TABLE "Booking" ADD COLUMN IF NOT EXISTS "pinWithheldAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Booking_customerId_pinWithheldAt_idx" ON "Booking"("customerId", "pinWithheldAt");

-- Past automatic releases are recorded as a SYSTEM move from COMPLETED to
-- PAYMENT_RELEASED; mark those bookings too.
UPDATE "Booking" AS b
SET "pinWithheldAt" = e."createdAt"
FROM (
  SELECT "bookingId", MIN("createdAt") AS "createdAt"
  FROM "BookingStatusEvent"
  WHERE "actor" = 'SYSTEM' AND "fromStatus" = 'COMPLETED' AND "toStatus" = 'PAYMENT_RELEASED'
  GROUP BY "bookingId"
) AS e
WHERE b."id" = e."bookingId" AND b."pinWithheldAt" IS NULL;
