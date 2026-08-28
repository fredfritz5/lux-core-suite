-- Restaurant Business Unit Program, Phase 11 (inventory/recipe
-- integration) — purely additive: two new tables, and two new nullable
-- columns on purchase_orders. No backfill needed — every existing
-- MenuItem simply has no recipe defined yet (auto-consumption is
-- opt-in per item), and every existing PurchaseOrder simply has no
-- linked InventoryItem (exactly today's manual-receive-only behavior).

CREATE TABLE "recipe_ingredients" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "quantityPerUnit" DECIMAL(10,3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recipe_ingredients_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "recipe_ingredients_itemType_itemId_inventoryItemId_key" ON "recipe_ingredients"("itemType", "itemId", "inventoryItemId");
CREATE INDEX "recipe_ingredients_tenantId_propertyId_idx" ON "recipe_ingredients"("tenantId", "propertyId");
CREATE INDEX "recipe_ingredients_itemType_itemId_idx" ON "recipe_ingredients"("itemType", "itemId");

ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "recipe_ingredients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recipe_ingredients" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "recipe_ingredients" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "recipe_ingredients" TO app_user;

CREATE TABLE "kitchen_order_item_consumptions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "kitchenOrderId" TEXT NOT NULL,
    "kitchenOrderItemId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "inventoryItemName" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(10,3) NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kitchen_order_item_consumptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "kitchen_order_item_consumptions_tenantId_idx" ON "kitchen_order_item_consumptions"("tenantId");
CREATE INDEX "kitchen_order_item_consumptions_kitchenOrderId_idx" ON "kitchen_order_item_consumptions"("kitchenOrderId");

ALTER TABLE "kitchen_order_item_consumptions" ADD CONSTRAINT "kitchen_order_item_consumptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "kitchen_order_item_consumptions" ADD CONSTRAINT "kitchen_order_item_consumptions_kitchenOrderId_fkey" FOREIGN KEY ("kitchenOrderId") REFERENCES "kitchen_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "kitchen_order_item_consumptions" ADD CONSTRAINT "kitchen_order_item_consumptions_kitchenOrderItemId_fkey" FOREIGN KEY ("kitchenOrderItemId") REFERENCES "kitchen_order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "kitchen_order_item_consumptions" ADD CONSTRAINT "kitchen_order_item_consumptions_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "kitchen_order_item_consumptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kitchen_order_item_consumptions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "kitchen_order_item_consumptions" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "kitchen_order_item_consumptions" TO app_user;

ALTER TABLE "purchase_orders" ADD COLUMN "inventoryItemId" TEXT;
ALTER TABLE "purchase_orders" ADD COLUMN "quantity" DECIMAL(10,2);
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
