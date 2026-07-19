-- Housekeeping task assignment: which staff member a room's current
-- cleaning task belongs to. Nullable, no backfill needed.
ALTER TABLE "rooms" ADD COLUMN "assignedToUserId" TEXT;
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
