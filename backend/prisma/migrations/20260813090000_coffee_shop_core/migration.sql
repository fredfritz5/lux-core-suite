-- ============================================================
-- Part 1: Coffee Shop / Cafeteria Business Unit core domain
-- Every table here is tenantId-only — no propertyId anywhere,
-- Coffee Shop genuinely does not depend on Accommodation/Property.
-- ============================================================

CREATE TABLE "coffee_shop_counters" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coffee_shop_counters_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "coffee_shop_counters_tenantId_idx" ON "coffee_shop_counters"("tenantId");
ALTER TABLE "coffee_shop_counters" ADD CONSTRAINT "coffee_shop_counters_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "coffee_shop_seating_areas" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coffee_shop_seating_areas_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "coffee_shop_seating_areas_tenantId_idx" ON "coffee_shop_seating_areas"("tenantId");
ALTER TABLE "coffee_shop_seating_areas" ADD CONSTRAINT "coffee_shop_seating_areas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "coffee_shop_menu_categories" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coffee_shop_menu_categories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "coffee_shop_menu_categories_tenantId_idx" ON "coffee_shop_menu_categories"("tenantId");
ALTER TABLE "coffee_shop_menu_categories" ADD CONSTRAINT "coffee_shop_menu_categories_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "coffee_shop_menu_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isAvailable" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coffee_shop_menu_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "coffee_shop_menu_items_tenantId_idx" ON "coffee_shop_menu_items"("tenantId");
ALTER TABLE "coffee_shop_menu_items" ADD CONSTRAINT "coffee_shop_menu_items_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_menu_items" ADD CONSTRAINT "coffee_shop_menu_items_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "coffee_shop_menu_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "coffee_shop_modifier_groups" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minSelect" INTEGER NOT NULL DEFAULT 0,
    "maxSelect" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coffee_shop_modifier_groups_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "coffee_shop_modifier_groups_tenantId_idx" ON "coffee_shop_modifier_groups"("tenantId");
ALTER TABLE "coffee_shop_modifier_groups" ADD CONSTRAINT "coffee_shop_modifier_groups_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "coffee_shop_modifiers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceDelta" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coffee_shop_modifiers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "coffee_shop_modifiers_tenantId_idx" ON "coffee_shop_modifiers"("tenantId");
ALTER TABLE "coffee_shop_modifiers" ADD CONSTRAINT "coffee_shop_modifiers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_modifiers" ADD CONSTRAINT "coffee_shop_modifiers_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "coffee_shop_modifier_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "coffee_shop_menu_item_modifier_groups" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "modifierGroupId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coffee_shop_menu_item_modifier_groups_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "coffee_shop_menu_item_modifier_groups_tenantId_idx" ON "coffee_shop_menu_item_modifier_groups"("tenantId");
CREATE UNIQUE INDEX "coffee_shop_menu_item_modifier_groups_menuItemId_modifierGroupId_key" ON "coffee_shop_menu_item_modifier_groups"("menuItemId", "modifierGroupId");
ALTER TABLE "coffee_shop_menu_item_modifier_groups" ADD CONSTRAINT "coffee_shop_menu_item_modifier_groups_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_menu_item_modifier_groups" ADD CONSTRAINT "coffee_shop_menu_item_modifier_groups_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "coffee_shop_menu_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_menu_item_modifier_groups" ADD CONSTRAINT "coffee_shop_menu_item_modifier_groups_modifierGroupId_fkey" FOREIGN KEY ("modifierGroupId") REFERENCES "coffee_shop_modifier_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "coffee_shop_counters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_counters" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_counters"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_counters" TO app_user;

ALTER TABLE "coffee_shop_seating_areas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_seating_areas" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_seating_areas"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_seating_areas" TO app_user;

ALTER TABLE "coffee_shop_menu_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_menu_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_menu_categories"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_menu_categories" TO app_user;

ALTER TABLE "coffee_shop_menu_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_menu_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_menu_items"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_menu_items" TO app_user;

ALTER TABLE "coffee_shop_modifier_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_modifier_groups" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_modifier_groups"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_modifier_groups" TO app_user;

ALTER TABLE "coffee_shop_modifiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_modifiers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_modifiers"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_modifiers" TO app_user;

ALTER TABLE "coffee_shop_menu_item_modifier_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_menu_item_modifier_groups" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_menu_item_modifier_groups"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_menu_item_modifier_groups" TO app_user;

-- ============================================================
-- Part 2: menu-item photos reuse the existing polymorphic MediaAsset —
-- one additive enum value, its own standalone statement (Postgres
-- requires ALTER TYPE ... ADD VALUE isolated from other enum use in the
-- same transaction).
-- ============================================================

ALTER TYPE "MediaCategory" ADD VALUE 'COFFEE_MENU_ITEM';

-- ============================================================
-- Part 3: new coffeeShop.* permission resources — backfilled for GM only
-- (matches "GM matches OWNER on everything" convention). No other
-- existing system role gets a default grant. New tenants get these via
-- DEFAULT_ROLE_RESOURCES at signup instead (permissionCatalog.ts).
-- ============================================================

INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.resource),
       t.id, 'GM', v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('coffeeShop.dashboard.view'),
  ('coffeeShop.counters.view'),
  ('coffeeShop.counters.manage'),
  ('coffeeShop.seatingAreas.view'),
  ('coffeeShop.seatingAreas.manage'),
  ('coffeeShop.menu.view'),
  ('coffeeShop.menu.manage'),
  ('coffeeShop.modifiers.view'),
  ('coffeeShop.modifiers.manage')
) AS v(resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
