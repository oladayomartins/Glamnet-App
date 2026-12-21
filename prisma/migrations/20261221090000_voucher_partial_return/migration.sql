-- Giving back part of a gift voucher's value on a booking: what a
-- cancellation fee didn't need, or a partial refund.
--
-- VoucherRedemption only, never Booking (see 20261217060000). A constant
-- default makes this a catalogue-only change in Postgres: no rewrite, and
-- only a brief lock on a small table.

-- AlterTable
ALTER TABLE "VoucherRedemption" ADD COLUMN "returnedMinor" INTEGER NOT NULL DEFAULT 0;
