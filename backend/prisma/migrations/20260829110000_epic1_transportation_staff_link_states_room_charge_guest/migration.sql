-- EPIC 1 gap-closure — Airport Transfers & Transportation.
--
-- 1. drivers gains staffId — same Staff-vs-User separation pattern as
--    spa_therapists.staffId/gym_trainers.staffId.
-- 2. TransferBookingStatus gains ASSIGNED (driver+vehicle set),
--    ARRIVED (vehicle physically at pickup), IN_PROGRESS (guest aboard,
--    en route to destination) — was previously REQUESTED->CONFIRMED->
--    EN_ROUTE->COMPLETED, collapsing 3 real dispatch states into one.
-- 3. transfer_bookings gains guestId (Guest Portal self-booking) and
--    roomId/reservationId (room-charge support, same auto-resolve +
--    pay-guard mechanism as Kitchen/Bar/Coffee Shop).

ALTER TABLE "drivers" ADD COLUMN "staffId" TEXT;
CREATE UNIQUE INDEX "drivers_staffId_key" ON "drivers"("staffId");
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TYPE "TransferBookingStatus" ADD VALUE 'ASSIGNED' AFTER 'CONFIRMED';
ALTER TYPE "TransferBookingStatus" ADD VALUE 'ARRIVED' AFTER 'EN_ROUTE';
ALTER TYPE "TransferBookingStatus" ADD VALUE 'IN_PROGRESS' AFTER 'ARRIVED';

ALTER TABLE "transfer_bookings" ADD COLUMN "guestId" TEXT;
ALTER TABLE "transfer_bookings" ADD COLUMN "roomId" TEXT;
ALTER TABLE "transfer_bookings" ADD COLUMN "reservationId" TEXT;
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
