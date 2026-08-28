-- Coffee Shop/Cafeteria operational-completeness pass — brings
-- CoffeeShopOrder up to the same POS-lifecycle depth Bar/Kitchen already
-- have (split/partial payment, void+auto-refund, order-level discount,
-- recipe-driven inventory consumption, variants, tabs, split checks,
-- M-Pesa). Purely additive/backfill-free.

ALTER TYPE "CoffeeShopOrderStatus" ADD VALUE 'VOIDED';

ALTER TABLE "coffee_shop_orders" ADD COLUMN "guestId" TEXT;
ALTER TABLE "coffee_shop_orders" ADD COLUMN "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "coffee_shop_orders" ADD COLUMN "discountReason" TEXT;
ALTER TABLE "coffee_shop_orders" ADD COLUMN "discountedByStaffId" TEXT;
ALTER TABLE "coffee_shop_orders" ADD COLUMN "discountedAt" TIMESTAMP(3);
ALTER TABLE "coffee_shop_orders" ADD COLUMN "voidReason" TEXT;
ALTER TABLE "coffee_shop_orders" ADD COLUMN "voidedByStaffId" TEXT;
ALTER TABLE "coffee_shop_orders" ADD COLUMN "voidedAt" TIMESTAMP(3);

ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_discountedByStaffId_fkey" FOREIGN KEY ("discountedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_voidedByStaffId_fkey" FOREIGN KEY ("voidedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_order_items" ADD COLUMN "variantId" TEXT;
ALTER TABLE "coffee_shop_order_items" ADD COLUMN "variantName" TEXT;

CREATE TABLE "coffee_shop_order_item_consumptions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "coffeeShopOrderId" TEXT NOT NULL,
    "coffeeShopOrderItemId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "inventoryItemName" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(10,3) NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coffee_shop_order_item_consumptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "coffee_shop_order_item_consumptions_tenantId_idx" ON "coffee_shop_order_item_consumptions"("tenantId");
CREATE INDEX "coffee_shop_order_item_consumptions_coffeeShopOrderId_idx" ON "coffee_shop_order_item_consumptions"("coffeeShopOrderId");

ALTER TABLE "coffee_shop_order_item_consumptions" ADD CONSTRAINT "coffee_shop_order_item_consumptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_order_item_consumptions" ADD CONSTRAINT "coffee_shop_order_item_consumptions_coffeeShopOrderId_fkey" FOREIGN KEY ("coffeeShopOrderId") REFERENCES "coffee_shop_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_order_item_consumptions" ADD CONSTRAINT "coffee_shop_order_item_consumptions_coffeeShopOrderItemId_fkey" FOREIGN KEY ("coffeeShopOrderItemId") REFERENCES "coffee_shop_order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_order_item_consumptions" ADD CONSTRAINT "coffee_shop_order_item_consumptions_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_order_item_consumptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_order_item_consumptions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_order_item_consumptions" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_order_item_consumptions" TO app_user;
