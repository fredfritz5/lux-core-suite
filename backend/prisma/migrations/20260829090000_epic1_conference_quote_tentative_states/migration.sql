-- EPIC 1 gap-closure — Conference & Events lifecycle: a quotation is not
-- automatically a confirmed booking. Adds QUOTED (between INQUIRY and
-- CONFIRMED) and TENTATIVE (between QUOTED and CONFIRMED) to the enum,
-- and two nullable fields on ConferenceBooking to make the quote step
-- carry real information rather than a bare status flip. Additive only —
-- existing INQUIRY/CONFIRMED/etc. rows and behavior are untouched.

ALTER TYPE "ConferenceBookingStatus" ADD VALUE IF NOT EXISTS 'QUOTED' AFTER 'INQUIRY';
ALTER TYPE "ConferenceBookingStatus" ADD VALUE IF NOT EXISTS 'TENTATIVE' AFTER 'QUOTED';

ALTER TABLE "conference_bookings" ADD COLUMN IF NOT EXISTS "quoteSentAt" TIMESTAMP(3);
ALTER TABLE "conference_bookings" ADD COLUMN IF NOT EXISTS "quoteValidUntil" TIMESTAMP(3);
