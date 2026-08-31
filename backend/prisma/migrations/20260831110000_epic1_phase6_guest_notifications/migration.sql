-- Phase 6.3 (guest-facing in-app notifications, 2026-08-31) — scope
-- Notification rows to a guest and a property, additively (nullable
-- columns; existing staff-facing IN_APP rows and SMS/EMAIL rows are
-- untouched, guestId/propertyId simply stay null on those).

ALTER TABLE "notifications" ADD COLUMN "guestId" TEXT;
ALTER TABLE "notifications" ADD COLUMN "propertyId" TEXT;

ALTER TABLE "notifications" ADD CONSTRAINT "notifications_guestId_fkey"
  FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "notifications_tenantId_guestId_createdAt_idx" ON "notifications"("tenantId", "guestId", "createdAt");
