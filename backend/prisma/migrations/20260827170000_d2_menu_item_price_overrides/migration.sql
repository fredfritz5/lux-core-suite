-- Restaurant Business Unit Program — channel-based price levels
-- (dine-in vs takeaway vs room-service vs counter). Purely additive: one
-- new table, no changes to any existing column.

CREATE TABLE "menu_item_price_overrides" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "orderType" "KitchenOrderType" NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "menu_item_price_overrides_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "menu_item_price_overrides_menuItemId_orderType_key" ON "menu_item_price_overrides"("menuItemId", "orderType");
CREATE INDEX "menu_item_price_overrides_tenantId_idx" ON "menu_item_price_overrides"("tenantId");

ALTER TABLE "menu_item_price_overrides" ADD CONSTRAINT "menu_item_price_overrides_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "menu_item_price_overrides" ADD CONSTRAINT "menu_item_price_overrides_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "menu_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "menu_item_price_overrides" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_item_price_overrides" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "menu_item_price_overrides" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "menu_item_price_overrides" TO app_user;
