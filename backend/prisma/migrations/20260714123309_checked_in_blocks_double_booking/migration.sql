-- A guest physically checked in must block a room just as strongly as a
-- CONFIRMED-but-not-yet-arrived booking does. Postgres exclusion constraints
-- can't be ALTERed in place -- drop and recreate with the wider predicate.
ALTER TABLE "reservations" DROP CONSTRAINT no_overlapping_reservations;

ALTER TABLE "reservations" ADD CONSTRAINT no_overlapping_reservations
  EXCLUDE USING gist (
    "roomId" WITH =,
    daterange("checkIn", "checkOut") WITH &&
  )
  WHERE ("status" IN ('CONFIRMED', 'CHECKED_IN'));