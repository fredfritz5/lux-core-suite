-- Phase 2 (staff-linking pattern extension, 2026-08-31) — migrate
-- Room.assignedToUserId and LostFoundItem.reportedByUserId/
-- resolvedByUserId to Staff-based attribution, additively (old columns
-- kept, deprecated but not dropped — no existing data is destroyed).

ALTER TABLE "rooms" ADD COLUMN "assignedToStaffId" TEXT;
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_assignedToStaffId_fkey"
  FOREIGN KEY ("assignedToStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "lost_found_items" ADD COLUMN "reportedByStaffId" TEXT;
ALTER TABLE "lost_found_items" ADD COLUMN "resolvedByStaffId" TEXT;
ALTER TABLE "lost_found_items" ADD CONSTRAINT "lost_found_items_reportedByStaffId_fkey"
  FOREIGN KEY ("reportedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "lost_found_items" ADD CONSTRAINT "lost_found_items_resolvedByStaffId_fkey"
  FOREIGN KEY ("resolvedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
