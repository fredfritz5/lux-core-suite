-- EPIC 1 gap-closure, Stage 2 (Bar & Lounge). Hand-written rather than
-- `prisma migrate diff`-generated: the live database has accumulated
-- unrelated drift against the migration history (stray FK-name/index-name
-- differences, and a menu_items.shortDescription column that predates
-- schema.prisma and isn't part of this change at all) — a raw diff would
-- have churned ~40 unrelated foreign keys and DROPPED shortDescription's
-- data. This migration touches only what Stage 2 actually adds.
--
-- 1. bar_modifier_groups/bar_modifiers/bar_drink_modifier_groups — Bar's
--    own reusable modifier library, mirroring
--    coffee_shop_modifier_groups/coffee_shop_modifiers/
--    coffee_shop_menu_item_modifier_groups exactly.
-- 2. bar_order_items gains comboId/comboName (combo ordering — the combo
--    catalog already supported Bar, it just wasn't orderable) and
--    voidedAt/voidedByStaffId/voidReason (per-line void, same convention
--    as kitchen_order_items). drinkId becomes nullable — exactly one of
--    drinkId/comboId is now set per line, same convention as
--    kitchen_order_items.menuItemId/comboId.
-- 3. bar_order_item_modifiers/bar_order_item_combo_selections — per-line
--    snapshots, mirroring coffee_shop_order_item_modifiers/
--    kitchen_order_item_combo_selections.
-- 4. bar_orders gains roomId/reservationId (room charge, mirroring
--    kitchen_orders exactly) and isOnHold/holdReason/heldAt/
--    mergedIntoOrderId (hold + merge, mirroring kitchen_orders exactly).

-- 1. Bar modifier library
CREATE TABLE "bar_modifier_groups" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "minSelect" INTEGER NOT NULL DEFAULT 0,
    "maxSelect" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bar_modifier_groups_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "bar_modifier_groups_tenantId_propertyId_idx" ON "bar_modifier_groups"("tenantId", "propertyId");
ALTER TABLE "bar_modifier_groups" ADD CONSTRAINT "bar_modifier_groups_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_modifier_groups" ADD CONSTRAINT "bar_modifier_groups_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_modifier_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_modifier_groups" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_modifier_groups" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_modifier_groups" TO app_user;

CREATE TABLE "bar_modifiers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceDelta" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bar_modifiers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "bar_modifiers_tenantId_propertyId_idx" ON "bar_modifiers"("tenantId", "propertyId");
ALTER TABLE "bar_modifiers" ADD CONSTRAINT "bar_modifiers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_modifiers" ADD CONSTRAINT "bar_modifiers_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_modifiers" ADD CONSTRAINT "bar_modifiers_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "bar_modifier_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_modifiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_modifiers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_modifiers" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_modifiers" TO app_user;

CREATE TABLE "bar_drink_modifier_groups" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "drinkId" TEXT NOT NULL,
    "modifierGroupId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bar_drink_modifier_groups_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "bar_drink_modifier_groups_drinkId_modifierGroupId_key" ON "bar_drink_modifier_groups"("drinkId", "modifierGroupId");
CREATE INDEX "bar_drink_modifier_groups_tenantId_propertyId_idx" ON "bar_drink_modifier_groups"("tenantId", "propertyId");
ALTER TABLE "bar_drink_modifier_groups" ADD CONSTRAINT "bar_drink_modifier_groups_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_drink_modifier_groups" ADD CONSTRAINT "bar_drink_modifier_groups_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_drink_modifier_groups" ADD CONSTRAINT "bar_drink_modifier_groups_drinkId_fkey" FOREIGN KEY ("drinkId") REFERENCES "bar_drinks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_drink_modifier_groups" ADD CONSTRAINT "bar_drink_modifier_groups_modifierGroupId_fkey" FOREIGN KEY ("modifierGroupId") REFERENCES "bar_modifier_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_drink_modifier_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_drink_modifier_groups" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_drink_modifier_groups" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_drink_modifier_groups" TO app_user;

-- 2. bar_order_items: combo lines + per-line void, drinkId -> nullable
ALTER TABLE "bar_order_items" ADD COLUMN "comboId" TEXT;
ALTER TABLE "bar_order_items" ADD COLUMN "comboName" TEXT;
ALTER TABLE "bar_order_items" ADD COLUMN "voidedAt" TIMESTAMP(3);
ALTER TABLE "bar_order_items" ADD COLUMN "voidedByStaffId" TEXT;
ALTER TABLE "bar_order_items" ADD COLUMN "voidReason" TEXT;

ALTER TABLE "bar_order_items" DROP CONSTRAINT "bar_order_items_drinkId_fkey";
ALTER TABLE "bar_order_items" ALTER COLUMN "drinkId" DROP NOT NULL;
ALTER TABLE "bar_order_items" ADD CONSTRAINT "bar_order_items_drinkId_fkey" FOREIGN KEY ("drinkId") REFERENCES "bar_drinks"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bar_order_items" ADD CONSTRAINT "bar_order_items_comboId_fkey" FOREIGN KEY ("comboId") REFERENCES "combos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bar_order_items" ADD CONSTRAINT "bar_order_items_voidedByStaffId_fkey" FOREIGN KEY ("voidedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Per-line modifier/combo-selection snapshots
CREATE TABLE "bar_order_item_modifiers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "barOrderItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceDelta" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "bar_order_item_modifiers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "bar_order_item_modifiers_tenantId_idx" ON "bar_order_item_modifiers"("tenantId");
ALTER TABLE "bar_order_item_modifiers" ADD CONSTRAINT "bar_order_item_modifiers_barOrderItemId_fkey" FOREIGN KEY ("barOrderItemId") REFERENCES "bar_order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_order_item_modifiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_order_item_modifiers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_order_item_modifiers" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_order_item_modifiers" TO app_user;

CREATE TABLE "bar_order_item_combo_selections" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "barOrderItemId" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "variantId" TEXT,
    "variantName" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "bar_order_item_combo_selections_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "bar_order_item_combo_selections_barOrderItemId_idx" ON "bar_order_item_combo_selections"("barOrderItemId");
ALTER TABLE "bar_order_item_combo_selections" ADD CONSTRAINT "bar_order_item_combo_selections_barOrderItemId_fkey" FOREIGN KEY ("barOrderItemId") REFERENCES "bar_order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_order_item_combo_selections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_order_item_combo_selections" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_order_item_combo_selections" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_order_item_combo_selections" TO app_user;

-- 4. bar_orders: room charge + hold + merge
ALTER TABLE "bar_orders" ADD COLUMN "roomId" TEXT;
ALTER TABLE "bar_orders" ADD COLUMN "reservationId" TEXT;
ALTER TABLE "bar_orders" ADD COLUMN "isOnHold" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "bar_orders" ADD COLUMN "holdReason" TEXT;
ALTER TABLE "bar_orders" ADD COLUMN "heldAt" TIMESTAMP(3);
ALTER TABLE "bar_orders" ADD COLUMN "mergedIntoOrderId" TEXT;
ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
