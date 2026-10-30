-- Phase 5 (3.1 / P5-03) - duplicate-submit protection for ADDING items to an open order (Restaurant and Bar tabs), and for
-- taking a Bar order. Additive only; ordered after 20261102110000_p4_payment_idempotency.
--
-- order_request_keys records "this request key has already been applied to this order, with this payload". It is written in the
-- SAME transaction as the item rows, so a rolled-back add leaves no key behind, and the unique index (not application code) makes
-- the second of two racing requests wait for the first and then see the key. Append-only: the runtime role may only SELECT and
-- INSERT. No row is created for any existing order (no backfill).
CREATE TABLE "order_request_keys" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "clientRequestId" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_request_keys_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_request_keys_scope_valid" CHECK ("scope" IN ('kitchen_order_items', 'bar_order_items'))
);
CREATE UNIQUE INDEX "order_request_keys_tenantId_scope_clientRequestId_key" ON "order_request_keys"("tenantId", "scope", "clientRequestId");
CREATE INDEX "order_request_keys_tenantId_orderId_idx" ON "order_request_keys"("tenantId", "orderId");
ALTER TABLE "order_request_keys" ADD CONSTRAINT "order_request_keys_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_request_keys" ADD CONSTRAINT "order_request_keys_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "order_request_keys" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "order_request_keys" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "order_request_keys" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT ON "order_request_keys" TO app_user;
REVOKE UPDATE, DELETE, TRUNCATE ON "order_request_keys" FROM app_user;

-- Taking a Bar order is idempotent on an optional client key (NULL keys never collide, so existing rows/callers are unaffected).
ALTER TABLE "bar_orders" ADD COLUMN "clientRequestId" TEXT;
CREATE UNIQUE INDEX "bar_orders_tenantId_clientRequestId_key" ON "bar_orders"("tenantId", "clientRequestId");
