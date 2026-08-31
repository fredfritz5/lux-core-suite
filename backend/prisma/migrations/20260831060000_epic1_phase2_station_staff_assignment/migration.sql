-- Phase 2 (staff-linking pattern extension, 2026-08-31) — "who's
-- stationed here right now" operational assignment for Restaurant/Bar/
-- Coffee Shop, distinct from the identity-link staffId already used by
-- SpaTherapist/GymTrainer/PoolInstructor/Driver (those are guest-
-- selectable bookable resources; a kitchen station or bar area is not).
-- Nullable, no FK constraint added at the DB level beyond the standard
-- one Prisma generates below — existing rows simply have no assignment
-- yet, same as every other nullable addition this session.

ALTER TABLE "kitchen_stations" ADD COLUMN "assignedStaffId" TEXT;
ALTER TABLE "kitchen_stations" ADD CONSTRAINT "kitchen_stations_assignedStaffId_fkey"
  FOREIGN KEY ("assignedStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "restaurant_dining_areas" ADD COLUMN "assignedStaffId" TEXT;
ALTER TABLE "restaurant_dining_areas" ADD CONSTRAINT "restaurant_dining_areas_assignedStaffId_fkey"
  FOREIGN KEY ("assignedStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bar_areas" ADD COLUMN "assignedStaffId" TEXT;
ALTER TABLE "bar_areas" ADD CONSTRAINT "bar_areas_assignedStaffId_fkey"
  FOREIGN KEY ("assignedStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_counters" ADD COLUMN "assignedStaffId" TEXT;
ALTER TABLE "coffee_shop_counters" ADD CONSTRAINT "coffee_shop_counters_assignedStaffId_fkey"
  FOREIGN KEY ("assignedStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
