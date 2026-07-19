-- A real, append-only record of completed staff work — the source of
-- truth for staff productivity metrics on the Operations Intelligence
-- Dashboard. Narrow on purpose: an action string, not a generic event
-- blob, so every row means "this person did this specific thing."
CREATE TABLE "staff_activity_logs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_activity_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "staff_activity_logs_tenantId_propertyId_createdAt_idx" ON "staff_activity_logs"("tenantId", "propertyId", "createdAt");

ALTER TABLE "staff_activity_logs" ADD CONSTRAINT "staff_activity_logs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_activity_logs" ADD CONSTRAINT "staff_activity_logs_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_activity_logs" ADD CONSTRAINT "staff_activity_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "staff_activity_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_activity_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "staff_activity_logs"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "staff_activity_logs" TO app_user;
