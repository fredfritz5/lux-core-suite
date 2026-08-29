-- EPIC 1 gap-closure — a hotel guest can now self-submit a pool booking
-- via the Guest Portal; this links it back to the Guest record, same
-- pattern as Conference/Gym/Transportation.

ALTER TABLE "pool_bookings" ADD COLUMN "guestId" TEXT;
ALTER TABLE "pool_bookings" ADD CONSTRAINT "pool_bookings_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
