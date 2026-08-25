-- ============================================================
-- Part 1: Pool & Recreation Business Unit core domain
-- Every table here is tenantId-only — no propertyId anywhere,
-- Pool & Recreation genuinely does not depend on Accommodation/Property.
--
-- Not to be confused with the pre-existing, unrelated FacilityType.POOL /
-- Facility / FacilityBooking system (propertyId-scoped, guest-bookable) —
-- left untouched entirely, same non-collision as Gym/Spa/Conference &
-- Events before it.
-- ============================================================

CREATE TABLE "pool_areas" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pool_areas_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pool_areas_tenantId_idx" ON "pool_areas"("tenantId");
ALTER TABLE "pool_areas" ADD CONSTRAINT "pool_areas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "pool_activity_categories" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pool_activity_categories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pool_activity_categories_tenantId_idx" ON "pool_activity_categories"("tenantId");
ALTER TABLE "pool_activity_categories" ADD CONSTRAINT "pool_activity_categories_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "pool_activities" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "poolId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "durationMinutes" INTEGER,
    "capacity" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pool_activities_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pool_activities_tenantId_idx" ON "pool_activities"("tenantId");
ALTER TABLE "pool_activities" ADD CONSTRAINT "pool_activities_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pool_activities" ADD CONSTRAINT "pool_activities_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "pool_activity_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pool_activities" ADD CONSTRAINT "pool_activities_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES "pool_areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "pool_instructors" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bio" TEXT,
    "specialties" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pool_instructors_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pool_instructors_tenantId_idx" ON "pool_instructors"("tenantId");
ALTER TABLE "pool_instructors" ADD CONSTRAINT "pool_instructors_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "pool_cabanas" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "poolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pool_cabanas_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pool_cabanas_tenantId_idx" ON "pool_cabanas"("tenantId");
CREATE UNIQUE INDEX "pool_cabanas_poolId_name_key" ON "pool_cabanas"("poolId", "name");
ALTER TABLE "pool_cabanas" ADD CONSTRAINT "pool_cabanas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pool_cabanas" ADD CONSTRAINT "pool_cabanas_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES "pool_areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "pool_loungers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "poolId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pool_loungers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pool_loungers_tenantId_idx" ON "pool_loungers"("tenantId");
CREATE UNIQUE INDEX "pool_loungers_poolId_name_key" ON "pool_loungers"("poolId", "name");
ALTER TABLE "pool_loungers" ADD CONSTRAINT "pool_loungers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pool_loungers" ADD CONSTRAINT "pool_loungers_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES "pool_areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "pool_equipment_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "poolId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "rentalPrice" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pool_equipment_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pool_equipment_items_tenantId_idx" ON "pool_equipment_items"("tenantId");
ALTER TABLE "pool_equipment_items" ADD CONSTRAINT "pool_equipment_items_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pool_equipment_items" ADD CONSTRAINT "pool_equipment_items_poolId_fkey" FOREIGN KEY ("poolId") REFERENCES "pool_areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "pool_areas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pool_areas" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pool_areas"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "pool_areas" TO app_user;

ALTER TABLE "pool_activity_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pool_activity_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pool_activity_categories"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "pool_activity_categories" TO app_user;

ALTER TABLE "pool_activities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pool_activities" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pool_activities"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "pool_activities" TO app_user;

ALTER TABLE "pool_instructors" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pool_instructors" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pool_instructors"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "pool_instructors" TO app_user;

ALTER TABLE "pool_cabanas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pool_cabanas" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pool_cabanas"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "pool_cabanas" TO app_user;

ALTER TABLE "pool_loungers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pool_loungers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pool_loungers"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "pool_loungers" TO app_user;

ALTER TABLE "pool_equipment_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pool_equipment_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pool_equipment_items"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "pool_equipment_items" TO app_user;

-- ============================================================
-- Part 2: pool/instructor photos reuse the existing polymorphic
-- MediaAsset — two additive enum values, each its own standalone
-- statement (Postgres requires ALTER TYPE ... ADD VALUE isolated from
-- other enum use in the same transaction).
-- ============================================================

ALTER TYPE "MediaCategory" ADD VALUE 'POOL_AREA';
ALTER TYPE "MediaCategory" ADD VALUE 'POOL_INSTRUCTOR';

-- ============================================================
-- Part 3: new poolRecreation.* permission resources — backfilled for GM
-- only (matches "GM matches OWNER on everything" convention). No other
-- existing system role gets a default grant. New tenants get these via
-- DEFAULT_ROLE_RESOURCES at signup instead (permissionCatalog.ts).
-- ============================================================

INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.resource),
       t.id, 'GM', v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('poolRecreation.dashboard.view'),
  ('poolRecreation.areas.view'),
  ('poolRecreation.areas.manage'),
  ('poolRecreation.activities.view'),
  ('poolRecreation.activities.manage'),
  ('poolRecreation.instructors.view'),
  ('poolRecreation.instructors.manage'),
  ('poolRecreation.rentals.view'),
  ('poolRecreation.rentals.manage')
) AS v(resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
