-- EPIC 1 gap-closure, Stage 3 (Coffee Shop). Hand-written, same
-- IF NOT EXISTS discipline as Stage 1's migration in case of drift, and
-- mirroring Stage 2 (Bar)'s migration structure exactly.
--
-- 1. coffee_shop_orders gains roomId/reservationId (room charge),
--    isOnHold/holdReason/heldAt/mergedIntoOrderId (hold + merge), and
--    queueNumber (pickup ticket number).
-- 2. coffee_shop_order_items gains comboId/comboName (combo ordering)
--    and voidedAt/voidedByStaffId/voidReason (per-line void).
--    menuItemId becomes nullable — exactly one of menuItemId/comboId is
--    now set per line, same convention as kitchen_order_items.
-- 3. coffee_shop_order_item_combo_selections — per-line combo-selection
--    snapshot, mirroring kitchen/bar's equivalent tables.

ALTER TABLE "coffee_shop_orders" ADD COLUMN IF NOT EXISTS "roomId" TEXT;
ALTER TABLE "coffee_shop_orders" ADD COLUMN IF NOT EXISTS "reservationId" TEXT;
ALTER TABLE "coffee_shop_orders" ADD COLUMN IF NOT EXISTS "queueNumber" INTEGER;
ALTER TABLE "coffee_shop_orders" ADD COLUMN IF NOT EXISTS "isOnHold" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "coffee_shop_orders" ADD COLUMN IF NOT EXISTS "holdReason" TEXT;
ALTER TABLE "coffee_shop_orders" ADD COLUMN IF NOT EXISTS "heldAt" TIMESTAMP(3);
ALTER TABLE "coffee_shop_orders" ADD COLUMN IF NOT EXISTS "mergedIntoOrderId" TEXT;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coffee_shop_orders_roomId_fkey') THEN
    ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coffee_shop_orders_reservationId_fkey') THEN
    ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "coffee_shop_order_items" ADD COLUMN IF NOT EXISTS "comboId" TEXT;
ALTER TABLE "coffee_shop_order_items" ADD COLUMN IF NOT EXISTS "comboName" TEXT;
ALTER TABLE "coffee_shop_order_items" ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMP(3);
ALTER TABLE "coffee_shop_order_items" ADD COLUMN IF NOT EXISTS "voidedByStaffId" TEXT;
ALTER TABLE "coffee_shop_order_items" ADD COLUMN IF NOT EXISTS "voidReason" TEXT;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coffee_shop_order_items_menuItemId_fkey') THEN
    ALTER TABLE "coffee_shop_order_items" DROP CONSTRAINT "coffee_shop_order_items_menuItemId_fkey";
  END IF;
END $$;
ALTER TABLE "coffee_shop_order_items" ALTER COLUMN "menuItemId" DROP NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coffee_shop_order_items_menuItemId_fkey') THEN
    ALTER TABLE "coffee_shop_order_items" ADD CONSTRAINT "coffee_shop_order_items_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "coffee_shop_menu_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coffee_shop_order_items_comboId_fkey') THEN
    ALTER TABLE "coffee_shop_order_items" ADD CONSTRAINT "coffee_shop_order_items_comboId_fkey" FOREIGN KEY ("comboId") REFERENCES "combos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coffee_shop_order_items_voidedByStaffId_fkey') THEN
    ALTER TABLE "coffee_shop_order_items" ADD CONSTRAINT "coffee_shop_order_items_voidedByStaffId_fkey" FOREIGN KEY ("voidedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "coffee_shop_order_item_combo_selections" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "coffeeShopOrderItemId" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "variantId" TEXT,
    "variantName" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "coffee_shop_order_item_combo_selections_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "coffee_shop_order_item_combo_selections_coffeeShopOrderIte_idx" ON "coffee_shop_order_item_combo_selections"("coffeeShopOrderItemId");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'coffee_shop_order_item_combo_selections_coffeeShopOrderIt_fkey') THEN
    ALTER TABLE "coffee_shop_order_item_combo_selections" ADD CONSTRAINT "coffee_shop_order_item_combo_selections_coffeeShopOrderIt_fkey" FOREIGN KEY ("coffeeShopOrderItemId") REFERENCES "coffee_shop_order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
ALTER TABLE "coffee_shop_order_item_combo_selections" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "coffee_shop_order_item_combo_selections" FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'coffee_shop_order_item_combo_selections' AND policyname = 'tenant_isolation') THEN
    CREATE POLICY tenant_isolation ON "coffee_shop_order_item_combo_selections" USING ("tenantId" = current_setting('app.current_tenant_id', true));
  END IF;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON "coffee_shop_order_item_combo_selections" TO app_user;
