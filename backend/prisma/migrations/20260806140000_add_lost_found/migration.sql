-- CreateEnum
CREATE TYPE "LostFoundCategory" AS ENUM ('ELECTRONICS', 'CLOTHING', 'JEWELRY', 'DOCUMENTS', 'BAGS', 'TOYS', 'OTHER');

-- CreateEnum
CREATE TYPE "LostFoundStatus" AS ENUM ('FOUND', 'CLAIMED', 'DISPOSED');

-- CreateTable
CREATE TABLE "lost_found_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomId" TEXT,
    "foundLocation" TEXT,
    "category" "LostFoundCategory" NOT NULL DEFAULT 'OTHER',
    "status" "LostFoundStatus" NOT NULL DEFAULT 'FOUND',
    "description" TEXT NOT NULL,
    "claimedByName" TEXT,
    "claimedByContact" TEXT,
    "resolutionNotes" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "reportedByUserId" TEXT,
    "resolvedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lost_found_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lost_found_items_tenantId_idx" ON "lost_found_items"("tenantId");

-- AddForeignKey
ALTER TABLE "lost_found_items" ADD CONSTRAINT "lost_found_items_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lost_found_items" ADD CONSTRAINT "lost_found_items_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lost_found_items" ADD CONSTRAINT "lost_found_items_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lost_found_items" ADD CONSTRAINT "lost_found_items_reportedByUserId_fkey" FOREIGN KEY ("reportedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lost_found_items" ADD CONSTRAINT "lost_found_items_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "lost_found_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "lost_found_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "lost_found_items"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "lost_found_items" TO app_user;

-- Backfill: give every EXISTING tenant the new lost_found_report/
-- lost_found_manage default grants (see permissionCatalog.ts). New
-- tenants from here on get these from seedDefaultPermissionsForTenant at
-- signup instead.
INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.role || v.resource),
       t.id, v.role::"UserRole", v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('GM','lost_found_report'), ('GM','lost_found_manage'),
  ('FRONT_DESK','lost_found_report'), ('FRONT_DESK','lost_found_manage'),
  ('HOUSEKEEPING','lost_found_report'),
  ('SECURITY','lost_found_report')
) AS v(role, resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
