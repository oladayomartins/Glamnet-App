-- A booking made from a search offer is for that vendor: priced on their own
-- menu and broadcast to them alone. Null keeps the open broadcast.
ALTER TABLE "Booking" ADD COLUMN "requestedProviderId" TEXT;
