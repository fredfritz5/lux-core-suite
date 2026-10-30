-- Phase 4 (P4-01) - duplicate-submit protection for taking a Restaurant order. Additive: one nullable column and a unique index.
-- NULL keys never collide in PostgreSQL, so existing rows and callers that send no key are unaffected; old application code ignores the column.
ALTER TABLE "kitchen_orders" ADD COLUMN "clientRequestId" TEXT;
CREATE UNIQUE INDEX "kitchen_orders_tenantId_clientRequestId_key" ON "kitchen_orders"("tenantId", "clientRequestId");
