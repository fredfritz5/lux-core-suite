-- ============================================================
-- Part 1: Spa Business Unit core domain
-- Every table here is tenantId-only — no propertyId anywhere,
-- Spa genuinely does not depend on Accommodation/Property.
-- ============================================================

CREATE TABLE "spa_treatment_categories" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_treatment_categories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "spa_treatment_categories_tenantId_idx" ON "spa_treatment_categories"("tenantId");
ALTER TABLE "spa_treatment_categories" ADD CONSTRAINT "spa_treatment_categories_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "spa_treatments" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "durationMinutes" INTEGER NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_treatments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "spa_treatments_tenantId_idx" ON "spa_treatments"("tenantId");
ALTER TABLE "spa_treatments" ADD CONSTRAINT "spa_treatments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_treatments" ADD CONSTRAINT "spa_treatments_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "spa_treatment_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "spa_treatment_rooms" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_treatment_rooms_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "spa_treatment_rooms_tenantId_idx" ON "spa_treatment_rooms"("tenantId");
ALTER TABLE "spa_treatment_rooms" ADD CONSTRAINT "spa_treatment_rooms_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "spa_therapists" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bio" TEXT,
    "specialties" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_therapists_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "spa_therapists_tenantId_idx" ON "spa_therapists"("tenantId");
ALTER TABLE "spa_therapists" ADD CONSTRAINT "spa_therapists_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "spa_therapist_availability" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "therapistId" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_therapist_availability_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "spa_therapist_availability_tenantId_idx" ON "spa_therapist_availability"("tenantId");
CREATE UNIQUE INDEX "spa_therapist_availability_therapistId_dayOfWeek_key" ON "spa_therapist_availability"("therapistId", "dayOfWeek");
ALTER TABLE "spa_therapist_availability" ADD CONSTRAINT "spa_therapist_availability_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_therapist_availability" ADD CONSTRAINT "spa_therapist_availability_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "spa_therapists"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "spa_packages" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_packages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "spa_packages_tenantId_idx" ON "spa_packages"("tenantId");
ALTER TABLE "spa_packages" ADD CONSTRAINT "spa_packages_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "spa_package_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "treatmentId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_package_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "spa_package_items_tenantId_idx" ON "spa_package_items"("tenantId");
CREATE UNIQUE INDEX "spa_package_items_packageId_treatmentId_key" ON "spa_package_items"("packageId", "treatmentId");
ALTER TABLE "spa_package_items" ADD CONSTRAINT "spa_package_items_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_package_items" ADD CONSTRAINT "spa_package_items_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "spa_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_package_items" ADD CONSTRAINT "spa_package_items_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "spa_treatments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "spa_treatment_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_treatment_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_treatment_categories"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_treatment_categories" TO app_user;

ALTER TABLE "spa_treatments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_treatments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_treatments"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_treatments" TO app_user;

ALTER TABLE "spa_treatment_rooms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_treatment_rooms" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_treatment_rooms"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_treatment_rooms" TO app_user;

ALTER TABLE "spa_therapists" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_therapists" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_therapists"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_therapists" TO app_user;

ALTER TABLE "spa_therapist_availability" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_therapist_availability" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_therapist_availability"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_therapist_availability" TO app_user;

ALTER TABLE "spa_packages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_packages" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_packages"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_packages" TO app_user;

ALTER TABLE "spa_package_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_package_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_package_items"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_package_items" TO app_user;

-- ============================================================
-- Part 2: treatment/therapist photos reuse the existing polymorphic
-- MediaAsset (same mechanism RoomType/RestaurantMenuItem already use) —
-- two additive enum values, each its own standalone statement (Postgres
-- requires ALTER TYPE ... ADD VALUE isolated from other enum use in the
-- same transaction).
-- ============================================================

ALTER TYPE "MediaCategory" ADD VALUE 'SPA_TREATMENT';
ALTER TYPE "MediaCategory" ADD VALUE 'SPA_THERAPIST';

-- ============================================================
-- Part 3: new spa.* permission resources — backfilled for GM only
-- (matches "GM matches OWNER on everything" convention). No other
-- existing system role gets a default grant. New tenants get these via
-- DEFAULT_ROLE_RESOURCES at signup instead (permissionCatalog.ts).
-- ============================================================

INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.resource),
       t.id, 'GM', v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('spa.dashboard.view'),
  ('spa.treatments.view'),
  ('spa.treatments.manage'),
  ('spa.treatmentRooms.view'),
  ('spa.treatmentRooms.manage'),
  ('spa.therapists.view'),
  ('spa.therapists.manage'),
  ('spa.packages.view'),
  ('spa.packages.manage')
) AS v(resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
