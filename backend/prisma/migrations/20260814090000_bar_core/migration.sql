-- ============================================================
-- Part 1: Bar & Lounge Business Unit core domain
-- Every table here is tenantId-only — no propertyId anywhere,
-- Bar & Lounge genuinely does not depend on Accommodation/Property.
-- ============================================================

CREATE TABLE "bar_areas" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bar_areas_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bar_areas_tenantId_idx" ON "bar_areas"("tenantId");
ALTER TABLE "bar_areas" ADD CONSTRAINT "bar_areas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "bar_tables" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "areaId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bar_tables_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bar_tables_tenantId_idx" ON "bar_tables"("tenantId");
CREATE UNIQUE INDEX "bar_tables_areaId_name_key" ON "bar_tables"("areaId", "name");
ALTER TABLE "bar_tables" ADD CONSTRAINT "bar_tables_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_tables" ADD CONSTRAINT "bar_tables_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "bar_areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "bar_seats" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "areaId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bar_seats_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bar_seats_tenantId_idx" ON "bar_seats"("tenantId");
CREATE UNIQUE INDEX "bar_seats_areaId_name_key" ON "bar_seats"("areaId", "name");
ALTER TABLE "bar_seats" ADD CONSTRAINT "bar_seats_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_seats" ADD CONSTRAINT "bar_seats_areaId_fkey" FOREIGN KEY ("areaId") REFERENCES "bar_areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "bar_drink_categories" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bar_drink_categories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bar_drink_categories_tenantId_idx" ON "bar_drink_categories"("tenantId");
ALTER TABLE "bar_drink_categories" ADD CONSTRAINT "bar_drink_categories_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "bar_drinks" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "isAlcoholic" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bar_drinks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bar_drinks_tenantId_idx" ON "bar_drinks"("tenantId");
ALTER TABLE "bar_drinks" ADD CONSTRAINT "bar_drinks_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_drinks" ADD CONSTRAINT "bar_drinks_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "bar_drink_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "bar_areas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_areas" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_areas"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_areas" TO app_user;

ALTER TABLE "bar_tables" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_tables" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_tables"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_tables" TO app_user;

ALTER TABLE "bar_seats" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_seats" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_seats"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_seats" TO app_user;

ALTER TABLE "bar_drink_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_drink_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_drink_categories"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_drink_categories" TO app_user;

ALTER TABLE "bar_drinks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_drinks" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_drinks"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_drinks" TO app_user;

-- ============================================================
-- Part 2: drink photos reuse the existing polymorphic MediaAsset — one
-- additive enum value, its own standalone statement (Postgres requires
-- ALTER TYPE ... ADD VALUE isolated from other enum use in the same
-- transaction).
-- ============================================================

ALTER TYPE "MediaCategory" ADD VALUE 'BAR_DRINK';

-- ============================================================
-- Part 3: new bar.* permission resources — backfilled for GM only
-- (matches "GM matches OWNER on everything" convention). No other
-- existing system role gets a default grant. New tenants get these via
-- DEFAULT_ROLE_RESOURCES at signup instead (permissionCatalog.ts).
-- ============================================================

INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.resource),
       t.id, 'GM', v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('bar.dashboard.view'),
  ('bar.areas.view'),
  ('bar.areas.manage'),
  ('bar.seating.view'),
  ('bar.seating.manage'),
  ('bar.drinks.view'),
  ('bar.drinks.manage')
) AS v(resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
