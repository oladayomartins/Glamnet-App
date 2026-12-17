-- The booking a support enquiry's typed reference was matched to.
ALTER TABLE "SupportEnquiry" ADD COLUMN "bookingId" TEXT;

ALTER TABLE "SupportEnquiry" ADD CONSTRAINT "SupportEnquiry_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "SupportEnquiry_bookingId_idx" ON "SupportEnquiry"("bookingId");

-- Earlier enquiries: keep the link for any that quoted a whole booking id
-- (the only kind the inbox's old link ever opened).
UPDATE "SupportEnquiry" e SET "bookingId" = b."id"
FROM "Booking" b
WHERE e."bookingId" IS NULL AND lower(btrim(e."bookingRef")) = b."id";
