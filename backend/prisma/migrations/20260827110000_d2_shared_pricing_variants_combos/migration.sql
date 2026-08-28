-- Restaurant Business Unit Program, Phase 2 — shared pricing infrastructure
-- (variants, combos, tax/discount on Payment). Genuinely additive: every
-- new table is new, every new column on existing tables is nullable or
-- defaulted, and the one column relaxed (kitchen_order_items.menuItemId
-- NOT NULL -> nullable) only widens what's allowed — no existing row
-- violates the new, looser constraint. No backfill needed.

-- 1. ItemVariant — polymorphic (itemType, itemId), reusable by any
--    catalog, not just MenuItem.
CREATE TABLE "item_variants" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceOverride" DECIMAL(10,2) NOT NULL,
    "costOverride" DECIMAL(10,2),
    "sku" TEXT,
    "prepTimeMinutes" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "item_variants_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "item_variants_tenantId_itemType_itemId_idx" ON "item_variants"("tenantId", "itemType", "itemId");
CREATE INDEX "item_variants_tenantId_propertyId_idx" ON "item_variants"("tenantId", "propertyId");

ALTER TABLE "item_variants" ADD CONSTRAINT "item_variants_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "item_variants" ADD CONSTRAINT "item_variants_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "item_variants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "item_variants" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "item_variants" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "item_variants" TO app_user;

-- 2. Combo + ComboComponent — generalizes the SpaPackage/SpaPackageItem
--    pattern (the one existing precedent for real component relationships
--    in this codebase) into shared infrastructure.
CREATE TABLE "combos" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "businessUnitId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isGuestVisible" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "combos_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "combos_tenantId_propertyId_idx" ON "combos"("tenantId", "propertyId");

ALTER TABLE "combos" ADD CONSTRAINT "combos_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "combos" ADD CONSTRAINT "combos_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "combos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "combos" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "combos" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "combos" TO app_user;

CREATE TABLE "combo_components" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "comboId" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "variantId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "choiceGroupId" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "combo_components_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "combo_components_comboId_idx" ON "combo_components"("comboId");
CREATE INDEX "combo_components_tenantId_idx" ON "combo_components"("tenantId");

ALTER TABLE "combo_components" ADD CONSTRAINT "combo_components_comboId_fkey" FOREIGN KEY ("comboId") REFERENCES "combos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "combo_components" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "combo_components" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "combo_components" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "combo_components" TO app_user;

-- 3. kitchen_order_items — a line can now be a combo (menuItemId nullable,
--    comboId/comboName added) and/or carry a selected variant.
ALTER TABLE "kitchen_order_items" ALTER COLUMN "menuItemId" DROP NOT NULL;
ALTER TABLE "kitchen_order_items" ADD COLUMN "comboId" TEXT;
ALTER TABLE "kitchen_order_items" ADD COLUMN "comboName" TEXT;
ALTER TABLE "kitchen_order_items" ADD COLUMN "variantId" TEXT;
ALTER TABLE "kitchen_order_items" ADD COLUMN "variantName" TEXT;

ALTER TABLE "kitchen_order_items" ADD CONSTRAINT "kitchen_order_items_comboId_fkey" FOREIGN KEY ("comboId") REFERENCES "combos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 4. kitchen_order_item_combo_selections — snapshot of which item/variant
--    fulfilled each slot of a combo line.
CREATE TABLE "kitchen_order_item_combo_selections" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kitchenOrderItemId" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "variantId" TEXT,
    "variantName" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "kitchen_order_item_combo_selections_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "kitchen_order_item_combo_selections_kitchenOrderItemId_idx" ON "kitchen_order_item_combo_selections"("kitchenOrderItemId");

ALTER TABLE "kitchen_order_item_combo_selections" ADD CONSTRAINT "kitchen_order_item_combo_selections_kitchenOrderItemId_fkey" FOREIGN KEY ("kitchenOrderItemId") REFERENCES "kitchen_order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "kitchen_order_item_combo_selections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kitchen_order_item_combo_selections" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "kitchen_order_item_combo_selections" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "kitchen_order_item_combo_selections" TO app_user;

-- 5. payments — informative tax/discount/service-charge breakdown.
--    `amount` (the actual total charged) is completely unchanged.
ALTER TABLE "payments" ADD COLUMN "subtotal" DECIMAL(10,2);
ALTER TABLE "payments" ADD COLUMN "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "payments" ADD COLUMN "discountReason" TEXT;
ALTER TABLE "payments" ADD COLUMN "discountedByStaffId" TEXT;
ALTER TABLE "payments" ADD COLUMN "taxAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "payments" ADD COLUMN "serviceChargeAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;

ALTER TABLE "payments" ADD CONSTRAINT "payments_discountedByStaffId_fkey" FOREIGN KEY ("discountedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
