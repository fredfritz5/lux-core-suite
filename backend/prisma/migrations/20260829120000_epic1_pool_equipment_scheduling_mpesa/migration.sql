-- EPIC 1 gap-closure — Pool & Recreation.
--
-- 1. PoolBookingItemKind gains EQUIPMENT — the brief explicitly calls
--    for a mixed cart of activity + cabana + equipment in one
--    transaction; the earlier slice deliberately deferred this.
-- 2. pool_booking_items gains equipmentItemId (FK to
--    pool_equipment_items, same structural pattern as cabanaId — a
--    bookable resource, not tied to the Inventory ledger) and
--    scheduledTime/endsAt — a real session time window for ACTIVITY
--    lines (PoolActivity itself has no date/time of its own).

ALTER TYPE "PoolBookingItemKind" ADD VALUE 'EQUIPMENT';

ALTER TABLE "pool_booking_items" ADD COLUMN "equipmentItemId" TEXT;
ALTER TABLE "pool_booking_items" ADD COLUMN "scheduledTime" TIMESTAMP(3);
ALTER TABLE "pool_booking_items" ADD COLUMN "endsAt" TIMESTAMP(3);
ALTER TABLE "pool_booking_items" ADD CONSTRAINT "pool_booking_items_equipmentItemId_fkey" FOREIGN KEY ("equipmentItemId") REFERENCES "pool_equipment_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
