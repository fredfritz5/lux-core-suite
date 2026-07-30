-- CreateEnum
CREATE TYPE "MaintenanceCategory" AS ENUM ('ELECTRICAL', 'PLUMBING', 'HVAC', 'APPLIANCE', 'FURNITURE', 'STRUCTURAL', 'PEST_CONTROL', 'OTHER');

-- CreateEnum
CREATE TYPE "MaintenancePriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "MaintenanceStatus" AS ENUM ('REPORTED', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "maintenance_tasks" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomId" TEXT,
    "category" "MaintenanceCategory" NOT NULL DEFAULT 'OTHER',
    "priority" "MaintenancePriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "MaintenanceStatus" NOT NULL DEFAULT 'REPORTED',
    "description" TEXT NOT NULL,
    "cost" DECIMAL(10,2),
    "resolutionNotes" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,
    "recurAfterDays" INTEGER,
    "nextDueAt" TIMESTAMP(3),
    "reportedByUserId" TEXT,
    "assignedToUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "maintenance_tasks_tenantId_idx" ON "maintenance_tasks"("tenantId");

-- AddForeignKey
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_reportedByUserId_fkey" FOREIGN KEY ("reportedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "maintenance_tasks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "maintenance_tasks" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "maintenance_tasks"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "maintenance_tasks" TO app_user;

-- Backfill: give every EXISTING tenant the new maintenance_report/
-- maintenance_manage default grants (see permissionCatalog.ts). New
-- tenants from here on get these from seedDefaultPermissionsForTenant at
-- signup instead; this one-time backfill is only for tenants that already
-- had a role_permissions row set before this module existed.
INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.role || v.resource),
       t.id, v.role::"UserRole", v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('GM','maintenance_report'), ('GM','maintenance_manage'),
  ('FRONT_DESK','maintenance_report'),
  ('HOUSEKEEPING','maintenance_report'),
  ('SECURITY','maintenance_report')
) AS v(role, resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;

