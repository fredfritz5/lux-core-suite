-- EPIC1 Phase 7 gap-closure — room-charge support for Spa, Gym (Personal
-- Training), Conference & Events, and Pool & Recreation. Kitchen/Bar/
-- Coffee Shop/Laundry/Transportation already have this exact
-- roomId->reservationId auto-resolve + pay-guard mechanism (see e.g.
-- 20260828130000_epic1_bar_modifiers_combos_hold_void_room_charge); these
-- four Business Units were built later and never got it, meaning a hotel
-- guest could not bill a spa treatment, PT session, conference booking,
-- or pool activity to their room the way they already can for a
-- restaurant meal or a bar tab.
--
-- spa_appointments uses accommodationRoomId (not roomId) since that
-- column name is already taken by the appointment's own SpaTreatmentRoom
-- reference — a different concept entirely.

ALTER TABLE "spa_appointments" ADD COLUMN "accommodationRoomId" TEXT;
ALTER TABLE "spa_appointments" ADD COLUMN "reservationId" TEXT;
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_accommodationRoomId_fkey" FOREIGN KEY ("accommodationRoomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "gym_personal_training_appointments" ADD COLUMN "roomId" TEXT;
ALTER TABLE "gym_personal_training_appointments" ADD COLUMN "reservationId" TEXT;
ALTER TABLE "gym_personal_training_appointments" ADD CONSTRAINT "gym_personal_training_appointments_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "gym_personal_training_appointments" ADD CONSTRAINT "gym_personal_training_appointments_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "conference_bookings" ADD COLUMN "roomId" TEXT;
ALTER TABLE "conference_bookings" ADD COLUMN "reservationId" TEXT;
ALTER TABLE "conference_bookings" ADD CONSTRAINT "conference_bookings_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "conference_bookings" ADD CONSTRAINT "conference_bookings_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pool_bookings" ADD COLUMN "roomId" TEXT;
ALTER TABLE "pool_bookings" ADD COLUMN "reservationId" TEXT;
ALTER TABLE "pool_bookings" ADD CONSTRAINT "pool_bookings_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "pool_bookings" ADD CONSTRAINT "pool_bookings_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
