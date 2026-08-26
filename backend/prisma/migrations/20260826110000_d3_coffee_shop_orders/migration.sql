-- Phase D3 continued: Coffee Shop's own Order model, replicating the Bar
-- Orders pattern (20260826090000). Hand-written, scoped to only the new
-- coffee_shop_orders/coffee_shop_order_items/coffee_shop_order_item_modifiers
-- tables — `prisma migrate diff` against the live DB also surfaced a large
-- amount of pre-existing, unrelated drift (FK action normalization across
-- nearly every other Business Unit's tables, a menu_items column drop, a
-- MediaCategory enum rewrite) that has nothing to do with this change and
-- is deliberately NOT included here; that drift needs its own separate,
-- reviewed migration if it's ever intentional.

CREATE TYPE "CoffeeShopOrderStatus" AS ENUM ('OPEN', 'PREPARING', 'SERVED', 'PAID', 'CANCELLED');

CREATE TABLE "coffee_shop_orders" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "counterId" TEXT,
    "seatingAreaId" TEXT,
    "guestName" TEXT,
    "staffId" TEXT,
    "status" "CoffeeShopOrderStatus" NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "coffee_shop_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "coffee_shop_order_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "coffeeShopOrderId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "coffee_shop_order_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "coffee_shop_order_item_modifiers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "coffeeShopOrderItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "priceDelta" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "coffee_shop_order_item_modifiers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "coffee_shop_orders_tenantId_propertyId_idx" ON "coffee_shop_orders"("tenantId", "propertyId");
CREATE INDEX "coffee_shop_order_items_tenantId_idx" ON "coffee_shop_order_items"("tenantId");
CREATE INDEX "coffee_shop_order_item_modifiers_tenantId_idx" ON "coffee_shop_order_item_modifiers"("tenantId");

ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_counterId_fkey" FOREIGN KEY ("counterId") REFERENCES "coffee_shop_counters"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_seatingAreaId_fkey" FOREIGN KEY ("seatingAreaId") REFERENCES "coffee_shop_seating_areas"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_order_items" ADD CONSTRAINT "coffee_shop_order_items_coffeeShopOrderId_fkey" FOREIGN KEY ("coffeeShopOrderId") REFERENCES "coffee_shop_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coffee_shop_order_items" ADD CONSTRAINT "coffee_shop_order_items_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "coffee_shop_menu_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_order_item_modifiers" ADD CONSTRAINT "coffee_shop_order_item_modifiers_coffeeShopOrderItemId_fkey" FOREIGN KEY ("coffeeShopOrderItemId") REFERENCES "coffee_shop_order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_orders"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_orders" TO app_user;

ALTER TABLE "coffee_shop_order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_order_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_order_items"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_order_items" TO app_user;

ALTER TABLE "coffee_shop_order_item_modifiers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_order_item_modifiers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "coffee_shop_order_item_modifiers"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_order_item_modifiers" TO app_user;
