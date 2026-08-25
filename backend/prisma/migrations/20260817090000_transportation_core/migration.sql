-- ============================================================
-- Part 1: Airport Transfers & Transportation Business Unit core domain
-- Every table here is tenantId-only — no propertyId anywhere,
-- Transportation genuinely does not depend on Accommodation/Property.
-- No pre-existing system to collide with — confirmed via search before
-- this build (see the Epic plan).
-- ============================================================

CREATE TYPE "VehicleStatus" AS ENUM ('AVAILABLE', 'ASSIGNED', 'IN_TRIP', 'MAINTENANCE', 'OUT_OF_SERVICE');
CREATE TYPE "TransferLocationType" AS ENUM ('PICKUP', 'DROPOFF', 'AIRPORT', 'OTHER');

CREATE TABLE "vehicles" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "plateNumber" TEXT NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year" INTEGER,
    "capacity" INTEGER NOT NULL,
    "status" "VehicleStatus" NOT NULL DEFAULT 'AVAILABLE',
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vehicles_tenantId_idx" ON "vehicles"("tenantId");
CREATE UNIQUE INDEX "vehicles_tenantId_plateNumber_key" ON "vehicles"("tenantId", "plateNumber");
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "drivers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "licenseNumber" TEXT,
    "licenseExpiry" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "drivers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "drivers_tenantId_idx" ON "drivers"("tenantId");
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "transfer_service_categories" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transfer_service_categories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "transfer_service_categories_tenantId_idx" ON "transfer_service_categories"("tenantId");
ALTER TABLE "transfer_service_categories" ADD CONSTRAINT "transfer_service_categories_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "transfer_locations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "type" "TransferLocationType" NOT NULL DEFAULT 'OTHER',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transfer_locations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "transfer_locations_tenantId_idx" ON "transfer_locations"("tenantId");
ALTER TABLE "transfer_locations" ADD CONSTRAINT "transfer_locations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "transfer_services" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "pickupLocationId" TEXT,
    "dropoffLocationId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "estimatedDurationMinutes" INTEGER,
    "capacity" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transfer_services_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "transfer_services_tenantId_idx" ON "transfer_services"("tenantId");
ALTER TABLE "transfer_services" ADD CONSTRAINT "transfer_services_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transfer_services" ADD CONSTRAINT "transfer_services_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "transfer_service_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transfer_services" ADD CONSTRAINT "transfer_services_pickupLocationId_fkey" FOREIGN KEY ("pickupLocationId") REFERENCES "transfer_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transfer_services" ADD CONSTRAINT "transfer_services_dropoffLocationId_fkey" FOREIGN KEY ("dropoffLocationId") REFERENCES "transfer_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "vehicles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vehicles" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "vehicles"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "vehicles" TO app_user;

ALTER TABLE "drivers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "drivers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "drivers"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "drivers" TO app_user;

ALTER TABLE "transfer_service_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transfer_service_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "transfer_service_categories"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "transfer_service_categories" TO app_user;

ALTER TABLE "transfer_locations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transfer_locations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "transfer_locations"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "transfer_locations" TO app_user;

ALTER TABLE "transfer_services" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transfer_services" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "transfer_services"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "transfer_services" TO app_user;

-- ============================================================
-- Part 2: vehicle/driver photos reuse the existing polymorphic
-- MediaAsset — two additive enum values, each its own standalone
-- statement (Postgres requires ALTER TYPE ... ADD VALUE isolated from
-- other enum use in the same transaction).
-- ============================================================

ALTER TYPE "MediaCategory" ADD VALUE 'VEHICLE';
ALTER TYPE "MediaCategory" ADD VALUE 'DRIVER';

-- ============================================================
-- Part 3: new transportation.* permission resources — backfilled for GM
-- only (matches "GM matches OWNER on everything" convention). No other
-- existing system role gets a default grant. New tenants get these via
-- DEFAULT_ROLE_RESOURCES at signup instead (permissionCatalog.ts).
-- ============================================================

INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.resource),
       t.id, 'GM', v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('transportation.dashboard.view'),
  ('transportation.vehicles.view'),
  ('transportation.vehicles.manage'),
  ('transportation.drivers.view'),
  ('transportation.drivers.manage'),
  ('transportation.services.view'),
  ('transportation.services.manage'),
  ('transportation.locations.view'),
  ('transportation.locations.manage')
) AS v(resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
