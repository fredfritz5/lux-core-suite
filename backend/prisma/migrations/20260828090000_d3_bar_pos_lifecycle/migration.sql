-- Bar & Lounge operational-completeness pass — brings BarOrder up to the
-- same POS-lifecycle depth KitchenOrder already has (Restaurant Business
-- Unit Program): a real VOIDED reversal state, order-level discount,
-- optional real Guest linkage, item-level variants (bottle/glass/shot),
-- and a recipe-consumption audit ledger. Purely additive/backfill-free —
-- every existing bar_orders/bar_order_items row simply has no discount/
-- void/guest/variant set yet, exactly today's behavior.

ALTER TYPE "BarOrderStatus" ADD VALUE 'VOIDED';

ALTER TABLE "bar_orders" ADD COLUMN "guestId" TEXT;
ALTER TABLE "bar_orders" ADD COLUMN "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "bar_orders" ADD COLUMN "discountReason" TEXT;
ALTER TABLE "bar_orders" ADD COLUMN "discountedByStaffId" TEXT;
ALTER TABLE "bar_orders" ADD COLUMN "discountedAt" TIMESTAMP(3);
ALTER TABLE "bar_orders" ADD COLUMN "voidReason" TEXT;
ALTER TABLE "bar_orders" ADD COLUMN "voidedByStaffId" TEXT;
ALTER TABLE "bar_orders" ADD COLUMN "voidedAt" TIMESTAMP(3);

ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_discountedByStaffId_fkey" FOREIGN KEY ("discountedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_voidedByStaffId_fkey" FOREIGN KEY ("voidedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bar_order_items" ADD COLUMN "variantId" TEXT;
ALTER TABLE "bar_order_items" ADD COLUMN "variantName" TEXT;

CREATE TABLE "bar_order_item_consumptions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "barOrderId" TEXT NOT NULL,
    "barOrderItemId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "inventoryItemName" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(10,3) NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bar_order_item_consumptions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bar_order_item_consumptions_tenantId_idx" ON "bar_order_item_consumptions"("tenantId");
CREATE INDEX "bar_order_item_consumptions_barOrderId_idx" ON "bar_order_item_consumptions"("barOrderId");

ALTER TABLE "bar_order_item_consumptions" ADD CONSTRAINT "bar_order_item_consumptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_order_item_consumptions" ADD CONSTRAINT "bar_order_item_consumptions_barOrderId_fkey" FOREIGN KEY ("barOrderId") REFERENCES "bar_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_order_item_consumptions" ADD CONSTRAINT "bar_order_item_consumptions_barOrderItemId_fkey" FOREIGN KEY ("barOrderItemId") REFERENCES "bar_order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_order_item_consumptions" ADD CONSTRAINT "bar_order_item_consumptions_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "bar_order_item_consumptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_order_item_consumptions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_order_item_consumptions" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_order_item_consumptions" TO app_user;
