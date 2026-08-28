-- EPIC 1 gap-closure, Stage 0 (shared foundation across Restaurant/Bar/
-- Coffee Shop). Three independent, additive changes:
--
-- 1. InventoryDepartment gains BAR/COFFEE_SHOP — those two order services
--    were tagging every recipe-consumption movement OTHER for lack of a
--    real value.
-- 2. inventory_items gains a nullable businessUnitId so stock can be
--    attributed to the Business Unit that owns it. Nullable and
--    unbackfilled on purpose — see the schema.prisma comment.
-- 3. Promotion/PromotionRedemption become polymorphic (same itemType/
--    itemId convention as item_variants/combos, same referenceType/
--    referenceId convention as payments) instead of hardwired to
--    MenuCategory/MenuItem/KitchenOrder, so Bar and Coffee Shop can use
--    promo codes too. Every existing row is backfilled in place: all
--    current promotions are Restaurant's (the only adopter so far), and
--    every existing redemption references a KitchenOrder.
--
-- (Room charge is NOT a PaymentMethod in this platform — it's handled by
-- an order resolving a real roomId/reservationId at creation time, same
-- mechanism KitchenOrder already has via createKitchenOrder's roomId
-- param + payKitchenOrder's reservationId guard. Bar/Coffee Shop get
-- their own roomId/reservationId fields in their own migrations, Stage 2/3.)

-- 1. Inventory department values for Bar/Coffee Shop
ALTER TYPE "InventoryDepartment" ADD VALUE 'BAR';
ALTER TYPE "InventoryDepartment" ADD VALUE 'COFFEE_SHOP';

-- 2. Inventory item -> Business Unit attribution
ALTER TABLE "inventory_items" ADD COLUMN "businessUnitId" TEXT;

-- 3a. Promotion: add businessUnitId (backfill to 'restaurant', the only
-- current adopter, then enforce NOT NULL), add polymorphic scope columns
ALTER TABLE "promotions" ADD COLUMN "businessUnitId" TEXT;
UPDATE "promotions" SET "businessUnitId" = 'restaurant' WHERE "businessUnitId" IS NULL;
ALTER TABLE "promotions" ALTER COLUMN "businessUnitId" SET NOT NULL;

ALTER TABLE "promotions" ADD COLUMN "scopeItemType" TEXT;
ALTER TABLE "promotions" ADD COLUMN "scopeItemId" TEXT;
UPDATE "promotions" SET "scopeItemType" = 'menu_category', "scopeItemId" = "scopeCategoryId" WHERE "scopeCategoryId" IS NOT NULL;
UPDATE "promotions" SET "scopeItemType" = 'menu_item', "scopeItemId" = "scopeMenuItemId" WHERE "scopeMenuItemId" IS NOT NULL;

ALTER TABLE "promotions" DROP CONSTRAINT "promotions_scopeCategoryId_fkey";
ALTER TABLE "promotions" DROP CONSTRAINT "promotions_scopeMenuItemId_fkey";
ALTER TABLE "promotions" DROP COLUMN "scopeCategoryId";
ALTER TABLE "promotions" DROP COLUMN "scopeMenuItemId";

CREATE INDEX "promotions_tenantId_businessUnitId_idx" ON "promotions"("tenantId", "businessUnitId");

-- 3b. PromotionRedemption: kitchenOrderId (hard FK) -> referenceType/
-- referenceId (soft reference, same convention as payments.referenceType/
-- referenceId)
ALTER TABLE "promotion_redemptions" ADD COLUMN "referenceType" TEXT;
ALTER TABLE "promotion_redemptions" ADD COLUMN "referenceId" TEXT;
UPDATE "promotion_redemptions" SET "referenceType" = 'kitchen_order', "referenceId" = "kitchenOrderId";
ALTER TABLE "promotion_redemptions" ALTER COLUMN "referenceType" SET NOT NULL;
ALTER TABLE "promotion_redemptions" ALTER COLUMN "referenceId" SET NOT NULL;

ALTER TABLE "promotion_redemptions" DROP CONSTRAINT "promotion_redemptions_kitchenOrderId_fkey";
ALTER TABLE "promotion_redemptions" DROP COLUMN "kitchenOrderId";

CREATE INDEX "promotion_redemptions_tenantId_referenceType_referenceId_idx" ON "promotion_redemptions"("tenantId", "referenceType", "referenceId");
