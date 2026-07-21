-- A guest actively being checked in must block a room just as strongly as
-- CONFIRMED or CHECKED_IN already do — otherwise a room could theoretically
-- be double-booked in the brief window reception is processing someone.
-- Postgres exclusion constraints can't be ALTERed in place — drop and
-- recreate with the wider predicate, in its own migration since a
-- brand-new enum value can't be referenced in the same transaction that
-- added it.
ALTER TABLE "reservations" DROP CONSTRAINT no_overlapping_reservations;

ALTER TABLE "reservations" ADD CONSTRAINT no_overlapping_reservations
  EXCLUDE USING gist (
    "roomId" WITH =,
    daterange("checkIn", "checkOut") WITH &&
  )
  WHERE ("status" IN ('CONFIRMED', 'CHECKING_IN', 'CHECKED_IN'));
