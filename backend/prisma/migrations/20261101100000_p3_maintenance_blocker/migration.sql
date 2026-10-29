-- Phase 3 (P3-05) - a technician can report WHY their own open job is stuck. Additive: two nullable columns, no backfill.
-- Old application code ignores them; they are cleared when the technician clears the blocker.
ALTER TABLE "maintenance_tasks" ADD COLUMN "blockedReason" TEXT;
ALTER TABLE "maintenance_tasks" ADD COLUMN "blockedAt" TIMESTAMP(3);
