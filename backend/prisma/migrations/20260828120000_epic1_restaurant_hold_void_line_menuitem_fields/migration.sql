-- EPIC 1 gap-closure, Stage 1 (Restaurant). Purely additive — every new
-- column is nullable or defaulted, no backfill needed.
--
-- Uses IF NOT EXISTS throughout: this migration's first attempt failed
-- partway through (menu_items.prepTimeMinutes already existed in the
-- live database — schema drift from earlier, uncommitted D2-era work
-- that never made it back into schema.prisma — sku/costPrice had
-- already been added by that failed run before it errored). Idempotent
-- guards make it safe to resolve-and-reapply regardless of exactly
-- where the first attempt stopped.
--
-- 1. menu_items gains sku/costPrice/prepTimeMinutes/dietaryTags — today
--    only item_variants carries these, so a base item with no variants
--    had none of the three (prepTimeMinutes already existed; the other
--    three are genuinely new here).
-- 2. kitchen_orders gains isOnHold/holdReason/heldAt (a layered flag, not
--    a new KitchenOrderStatus value — see schema.prisma's own comment)
--    and mergedIntoOrderId (audit trail for mergeOrders).
-- 3. kitchen_order_items gains voidedAt/voidedByStaffId/voidReason — a
--    voided LINE, distinct from voiding the whole order.

ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "sku" TEXT;
ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "costPrice" DECIMAL(10,2);
ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "prepTimeMinutes" INTEGER;
ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "dietaryTags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "kitchen_orders" ADD COLUMN IF NOT EXISTS "isOnHold" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "kitchen_orders" ADD COLUMN IF NOT EXISTS "holdReason" TEXT;
ALTER TABLE "kitchen_orders" ADD COLUMN IF NOT EXISTS "heldAt" TIMESTAMP(3);
ALTER TABLE "kitchen_orders" ADD COLUMN IF NOT EXISTS "mergedIntoOrderId" TEXT;

ALTER TABLE "kitchen_order_items" ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMP(3);
ALTER TABLE "kitchen_order_items" ADD COLUMN IF NOT EXISTS "voidedByStaffId" TEXT;
ALTER TABLE "kitchen_order_items" ADD COLUMN IF NOT EXISTS "voidReason" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'kitchen_order_items_voidedByStaffId_fkey'
  ) THEN
    ALTER TABLE "kitchen_order_items" ADD CONSTRAINT "kitchen_order_items_voidedByStaffId_fkey" FOREIGN KEY ("voidedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
