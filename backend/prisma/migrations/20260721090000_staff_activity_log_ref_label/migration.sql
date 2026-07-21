-- A human-readable label for whatever a staff activity log entry is
-- about (a room's label, a guest's name) — nullable, additive, no
-- backfill needed for existing rows (they just won't have a label).
ALTER TABLE "staff_activity_logs" ADD COLUMN "refLabel" TEXT;
