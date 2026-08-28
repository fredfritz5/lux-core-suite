-- Restaurant Business Unit Program, Phase 3 (POS lifecycle) — typed order
-- type, VOIDED order status, REFUNDED payment status, order-level
-- discount, and split-payment support (no schema change needed for split
-- payment itself — it's enabled just by kitchen_orders no longer being
-- flipped to PAID by a single hardcoded full-amount payment; see
-- kitchenService.ts). Purely additive except one backfill (orderType for
-- existing rows, since a plain default would mislabel every pre-existing
-- Room Service order as DINE_IN).

-- 1. KitchenOrderType — new enum, and the column on kitchen_orders.
CREATE TYPE "KitchenOrderType" AS ENUM ('DINE_IN', 'TAKEAWAY', 'ROOM_SERVICE', 'COUNTER');

ALTER TABLE "kitchen_orders" ADD COLUMN "orderType" "KitchenOrderType" NOT NULL DEFAULT 'DINE_IN';

-- Backfill from the same signal the type used to be inferred from
-- (Phase 0 audit finding #1) — this is a one-time correction of existing
-- rows only; every order created from now on sets orderType explicitly at
-- creation time instead of relying on this inference ever again.
UPDATE "kitchen_orders" SET "orderType" = 'ROOM_SERVICE' WHERE "roomId" IS NOT NULL;
UPDATE "kitchen_orders" SET "orderType" = 'DINE_IN' WHERE "roomId" IS NULL AND "restaurantTableId" IS NOT NULL;
UPDATE "kitchen_orders" SET "orderType" = 'COUNTER' WHERE "roomId" IS NULL AND "restaurantTableId" IS NULL;

-- 2. VOIDED order status.
ALTER TYPE "KitchenOrderStatus" ADD VALUE 'VOIDED';

-- 3. Order-level discount + void fields on kitchen_orders.
ALTER TABLE "kitchen_orders" ADD COLUMN "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "kitchen_orders" ADD COLUMN "discountReason" TEXT;
ALTER TABLE "kitchen_orders" ADD COLUMN "discountedByStaffId" TEXT;
ALTER TABLE "kitchen_orders" ADD COLUMN "discountedAt" TIMESTAMP(3);
ALTER TABLE "kitchen_orders" ADD COLUMN "voidReason" TEXT;
ALTER TABLE "kitchen_orders" ADD COLUMN "voidedByStaffId" TEXT;
ALTER TABLE "kitchen_orders" ADD COLUMN "voidedAt" TIMESTAMP(3);

ALTER TABLE "kitchen_orders" ADD CONSTRAINT "kitchen_orders_discountedByStaffId_fkey" FOREIGN KEY ("discountedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "kitchen_orders" ADD CONSTRAINT "kitchen_orders_voidedByStaffId_fkey" FOREIGN KEY ("voidedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. REFUNDED payment status, and refund fields on payments.
ALTER TYPE "PaymentStatus" ADD VALUE 'REFUNDED';

ALTER TABLE "payments" ADD COLUMN "refundReason" TEXT;
ALTER TABLE "payments" ADD COLUMN "refundedByStaffId" TEXT;
ALTER TABLE "payments" ADD COLUMN "refundedAt" TIMESTAMP(3);

ALTER TABLE "payments" ADD CONSTRAINT "payments_refundedByStaffId_fkey" FOREIGN KEY ("refundedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
