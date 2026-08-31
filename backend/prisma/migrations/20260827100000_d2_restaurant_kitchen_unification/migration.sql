-- Phase D2 (Business Unit Operational Completeness Program) — Restaurant/
-- Kitchen unification. An RLS-bypassed inspection (superuser connection,
-- since the earlier app_user-scoped check was silently zeroed out by the
-- tenant_isolation policy with no session tenant set) found real dev/test
-- rows in both menu_items and restaurant_menu_items/restaurant_menu_categories
-- across several tenants — so, unlike the Staff/Workforce migration this
-- one follows, this migration backfills real data rather than assuming
-- empty tables.

-- 1. New MenuCategory model — the one category system menu_items now uses,
--    replacing both the coarse MenuItemCategory enum and the separate,
--    never-orderable RestaurantMenuCategory table.
CREATE TABLE "menu_categories" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isGuestVisible" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_categories_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "menu_categories_tenantId_propertyId_idx" ON "menu_categories"("tenantId", "propertyId");

ALTER TABLE "menu_categories" ADD CONSTRAINT "menu_categories_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "menu_categories" ADD CONSTRAINT "menu_categories_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "menu_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "menu_categories" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "menu_categories" TO app_user;

-- 2. One synthetic MenuCategory per (tenantId, propertyId, category-enum-
--    value) actually used by an existing menu_items row today — "Food" /
--    "Beverage" / "Other" — so every pre-existing row has somewhere valid
--    to point its new categoryId at. Deterministic id (not a cuid, since
--    this row is migration-created, not app-created) so the later UPDATE
--    can recompute the same id without a temp table.
INSERT INTO "menu_categories" ("id", "tenantId", "propertyId", "name", "displayOrder", "isActive", "isGuestVisible", "createdAt")
SELECT DISTINCT
  'legacy_' || md5(mi."tenantId" || '|' || mi."propertyId" || '|' || mi."category"::text),
  mi."tenantId",
  mi."propertyId",
  INITCAP(LOWER(mi."category"::text)),
  0,
  true,
  true,
  now()
FROM "menu_items" mi;

-- 3. menu_items gains categoryId (backfilled from the legacy categories
--    just created above) plus the richer fields RestaurantMenuItem had.
--    Deployment gap-closure: `description` was originally assumed to
--    already exist here (added manually, out of band, against whichever
--    database this migration was first written against) — but running
--    this migration against a genuinely from-scratch database (no manual
--    patches ever applied) proved that assumption wrong, so it's created
--    here explicitly now, the same defensive IF NOT EXISTS way
--    prepTimeMinutes already is (see
--    20260828120000_epic1_restaurant_hold_void_line_menuitem_fields) —
--    safe whether this column already exists in a given environment or
--    not.
ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "description" TEXT;
ALTER TABLE "menu_items" ADD COLUMN "categoryId" TEXT;
ALTER TABLE "menu_items" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "menu_items" ADD COLUMN "isGuestVisible" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "menu_items" ADD COLUMN "displayOrder" INTEGER NOT NULL DEFAULT 0;

UPDATE "menu_items" mi
SET "categoryId" = 'legacy_' || md5(mi."tenantId" || '|' || mi."propertyId" || '|' || mi."category"::text);

-- 4. Copy every real RestaurantMenuCategory/RestaurantMenuItem row over,
--    reusing their own ids (both tables are being dropped in this same
--    migration, so there is no id-space collision risk) — this is what
--    preserves the categories/items real Owners already configured via
--    the Restaurant admin screens, and keeps every MediaAsset row already
--    tagged RESTAURANT_MENU_ITEM/linkedToId = <old id> pointing at a still-
--    valid row.
INSERT INTO "menu_categories" ("id", "tenantId", "propertyId", "name", "description", "displayOrder", "isActive", "isGuestVisible", "createdAt")
SELECT "id", "tenantId", "propertyId", "name", "description", "displayOrder", "isActive", "isGuestVisible", "createdAt"
FROM "restaurant_menu_categories";

INSERT INTO "menu_items" ("id", "tenantId", "propertyId", "categoryId", "name", "description", "price", "isActive", "available", "isGuestVisible", "displayOrder", "createdAt")
SELECT "id", "tenantId", "propertyId", "categoryId", "name", "description", "price", "isActive", "isAvailable", "isGuestVisible", "displayOrder", "createdAt"
FROM "restaurant_menu_items";

-- 5. Now that every menu_items row (pre-existing and just-copied) has a
--    categoryId, the column can be made required and FK-constrained.
ALTER TABLE "menu_items" ALTER COLUMN "categoryId" SET NOT NULL;
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "menu_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "menu_items" DROP COLUMN "category";
DROP TYPE "MenuItemCategory";

CREATE INDEX "menu_items_tenantId_propertyId_idx" ON "menu_items"("tenantId", "propertyId");

-- 6. Retire RestaurantMenuItem/RestaurantMenuCategory entirely — every row
--    that was in them now lives in menu_categories/menu_items instead.
DROP TABLE "restaurant_menu_items";
DROP TABLE "restaurant_menu_categories";

-- 7. kitchen_orders — attach dine-in orders to a real RestaurantTable, and
--    record who actually took the order (resolved via
--    resolveStaffIdForUser at creation time), distinct from
--    assignedToStaffId (who's working the ticket). Both nullable with no
--    backfill needed — every existing order simply had neither concept
--    before now, which stays correct/expected for historical rows.
ALTER TABLE "kitchen_orders" ADD COLUMN "restaurantTableId" TEXT;
ALTER TABLE "kitchen_orders" ADD COLUMN "takenByStaffId" TEXT;

ALTER TABLE "kitchen_orders" ADD CONSTRAINT "kitchen_orders_restaurantTableId_fkey" FOREIGN KEY ("restaurantTableId") REFERENCES "restaurant_tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "kitchen_orders" ADD CONSTRAINT "kitchen_orders_takenByStaffId_fkey" FOREIGN KEY ("takenByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "kitchen_orders_tenantId_propertyId_idx" ON "kitchen_orders"("tenantId", "propertyId");

-- 8. A walk-in/dine-in KitchenOrder can now be settled directly (no
--    reservation/folio involved) through the same generalized Payment
--    model Bar/Spa/Coffee Shop already use. Added as the last statement in
--    this migration transaction since the new enum value cannot be
--    referenced by any statement earlier in the same transaction.
ALTER TYPE "KitchenOrderStatus" ADD VALUE 'PAID';
