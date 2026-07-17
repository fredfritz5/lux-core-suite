-- Row-level security for the new operations-chain tables, exactly the
-- same pattern as every other tenant-owned table in this project: RLS +
-- FORCE (so even the table owner can't bypass it) + a tenant_isolation
-- policy keyed on the same session-local setting every other table uses.

ALTER TABLE "menu_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "menu_items"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "menu_items" TO app_user;

ALTER TABLE "kitchen_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kitchen_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "kitchen_orders"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "kitchen_orders" TO app_user;

ALTER TABLE "kitchen_order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kitchen_order_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "kitchen_order_items"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "kitchen_order_items" TO app_user;

ALTER TABLE "laundry_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "laundry_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "laundry_requests"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "laundry_requests" TO app_user;

ALTER TABLE "security_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "security_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "security_logs"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "security_logs" TO app_user;

ALTER TABLE "suppliers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "suppliers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "suppliers"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "suppliers" TO app_user;

ALTER TABLE "purchase_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "purchase_orders"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "purchase_orders" TO app_user;

ALTER TABLE "expenses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "expenses" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "expenses"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "expenses" TO app_user;
