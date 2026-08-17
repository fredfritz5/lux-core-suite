-- ============================================================
-- Part 1: Restaurant Business Unit core domain
-- Every table here is tenantId-only — no propertyId anywhere,
-- Restaurant genuinely does not depend on Accommodation/Property.
-- ============================================================

CREATE TABLE "restaurant_dining_areas" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restaurant_dining_areas_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "restaurant_dining_areas_tenantId_idx" ON "restaurant_dining_areas"("tenantId");
ALTER TABLE "restaurant_dining_areas" ADD CONSTRAINT "restaurant_dining_areas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TYPE "RestaurantTableStatus" AS ENUM ('AVAILABLE', 'OCCUPIED', 'RESERVED', 'CLEANING', 'OUT_OF_SERVICE');

CREATE TABLE "restaurant_tables" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "diningAreaId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "minCapacity" INTEGER,
    "status" "RestaurantTableStatus" NOT NULL DEFAULT 'AVAILABLE',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restaurant_tables_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "restaurant_tables_tenantId_idx" ON "restaurant_tables"("tenantId");
CREATE UNIQUE INDEX "restaurant_tables_diningAreaId_name_key" ON "restaurant_tables"("diningAreaId", "name");
ALTER TABLE "restaurant_tables" ADD CONSTRAINT "restaurant_tables_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "restaurant_tables" ADD CONSTRAINT "restaurant_tables_diningAreaId_fkey" FOREIGN KEY ("diningAreaId") REFERENCES "restaurant_dining_areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "restaurant_menu_categories" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isGuestVisible" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restaurant_menu_categories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "restaurant_menu_categories_tenantId_idx" ON "restaurant_menu_categories"("tenantId");
ALTER TABLE "restaurant_menu_categories" ADD CONSTRAINT "restaurant_menu_categories_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "restaurant_menu_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "isGuestVisible" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restaurant_menu_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "restaurant_menu_items_tenantId_idx" ON "restaurant_menu_items"("tenantId");
ALTER TABLE "restaurant_menu_items" ADD CONSTRAINT "restaurant_menu_items_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "restaurant_menu_items" ADD CONSTRAINT "restaurant_menu_items_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "restaurant_menu_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "restaurant_dining_areas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "restaurant_dining_areas" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "restaurant_dining_areas"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "restaurant_dining_areas" TO app_user;

ALTER TABLE "restaurant_tables" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "restaurant_tables" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "restaurant_tables"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "restaurant_tables" TO app_user;

ALTER TABLE "restaurant_menu_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "restaurant_menu_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "restaurant_menu_categories"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "restaurant_menu_categories" TO app_user;

ALTER TABLE "restaurant_menu_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "restaurant_menu_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "restaurant_menu_items"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "restaurant_menu_items" TO app_user;

-- ============================================================
-- Part 2: menu item photos reuse the existing polymorphic MediaAsset
-- (same mechanism RoomType already uses) — one additive enum value.
-- ============================================================

ALTER TYPE "MediaCategory" ADD VALUE 'RESTAURANT_MENU_ITEM';

-- ============================================================
-- Part 3: new restaurant.* permission resources — backfilled for GM
-- only (matches "GM matches OWNER on everything" convention). No other
-- existing system role gets a default grant; a deliberate scope call,
-- see progress_razzo.html. New tenants get these via DEFAULT_ROLE_RESOURCES
-- at signup instead (permissionCatalog.ts).
-- ============================================================

INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.resource),
       t.id, 'GM', v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('restaurant.dashboard.view'),
  ('restaurant.diningAreas.view'),
  ('restaurant.diningAreas.manage'),
  ('restaurant.tables.view'),
  ('restaurant.tables.manage'),
  ('restaurant.menu.view'),
  ('restaurant.menu.manage')
) AS v(resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
