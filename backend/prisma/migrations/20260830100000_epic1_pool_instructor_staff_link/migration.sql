-- EPIC1 Phase 6 gap-closure — Pool & Recreation.
--
-- pool_instructors gains staffId — links the display/scheduling record
-- to the real workforce entity (Staff), previously completely
-- disconnected (no employee number, shift, attendance, leave), the
-- exact gap Spa/Gym/Transportation already closed for their own
-- therapist/trainer/driver directory records. See
-- 20260828150000_epic1_spa_staff_link_double_booking_guest_packages_retail
-- for the identical pattern applied there.

ALTER TABLE "pool_instructors" ADD COLUMN "staffId" TEXT;
CREATE UNIQUE INDEX "pool_instructors_staffId_key" ON "pool_instructors"("staffId");
ALTER TABLE "pool_instructors" ADD CONSTRAINT "pool_instructors_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
