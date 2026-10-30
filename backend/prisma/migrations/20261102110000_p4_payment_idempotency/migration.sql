-- Phase 4 (P4-04) - duplicate-submit protection for a Restaurant collection. Additive: one nullable column and a unique index.
-- NULL keys never collide in PostgreSQL, so every existing payment and every caller that sends no key is unaffected; old code ignores the column.
ALTER TABLE "payments" ADD COLUMN "clientRequestId" TEXT;
CREATE UNIQUE INDEX "payments_tenantId_clientRequestId_key" ON "payments"("tenantId", "clientRequestId");
