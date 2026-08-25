-- ============================================================
-- Part 1: Laundry Services Business Unit core domain
-- Every table here is tenantId-only — no propertyId anywhere,
-- Laundry Services genuinely does not depend on Accommodation/Property.
--
-- Deliberately separate from the old, pre-existing "laundry_requests"
-- table (guest room-pickup requests, free-text itemsDescription, no
-- catalog) — no shared tables, no shared routes, no shared permission
-- resources. This unit is namespaced "laundry_service(s)" throughout to
-- avoid any name collision with that system.
-- ============================================================

CREATE TABLE "laundry_service_categories" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "laundry_service_categories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "laundry_service_categories_tenantId_idx" ON "laundry_service_categories"("tenantId");
ALTER TABLE "laundry_service_categories" ADD CONSTRAINT "laundry_service_categories_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "laundry_services" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "turnaroundHours" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "laundry_services_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "laundry_services_tenantId_idx" ON "laundry_services"("tenantId");
ALTER TABLE "laundry_services" ADD CONSTRAINT "laundry_services_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "laundry_services" ADD CONSTRAINT "laundry_services_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "laundry_service_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "laundry_service_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "laundry_service_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "laundry_service_categories"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "laundry_service_categories" TO app_user;

ALTER TABLE "laundry_services" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "laundry_services" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "laundry_services"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "laundry_services" TO app_user;

-- ============================================================
-- Part 2: new laundryServices.* permission resources — backfilled for GM
-- only (matches "GM matches OWNER on everything" convention). No other
-- existing system role gets a default grant. New tenants get these via
-- DEFAULT_ROLE_RESOURCES at signup instead (permissionCatalog.ts).
-- ============================================================

INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.resource),
       t.id, 'GM', v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('laundryServices.dashboard.view'),
  ('laundryServices.services.view'),
  ('laundryServices.services.manage')
) AS v(resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
