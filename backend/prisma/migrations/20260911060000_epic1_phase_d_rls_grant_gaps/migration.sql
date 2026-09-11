-- Phase D-inventory browser verification (2026-09-11) found 7 tables
-- created across two migrations (Phase 5's stock_counts/
-- stock_count_lines/inventory_transfers/equipment, and this pass's own
-- supplier_items/purchase_order_lines/spa_treatment_consumptions) that
-- were never given the standard tenant_isolation RLS policy or GRANT
-- app_user needs to touch them at all — every query against any of
-- them fails with "permission denied for table X". Dormant until now
-- because nothing had ever actually called their routes end-to-end
-- (typecheck and code review don't execute SQL). Same standard policy
-- every other tenant-owned table already has, applied per
-- 20260825090000_property_boundary_rls_gaps's own precedent.
ALTER TABLE "stock_counts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_counts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "stock_counts" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "stock_counts" TO app_user;

ALTER TABLE "stock_count_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "stock_count_lines" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "stock_count_lines" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "stock_count_lines" TO app_user;

ALTER TABLE "inventory_transfers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_transfers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "inventory_transfers" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "inventory_transfers" TO app_user;

ALTER TABLE "equipment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "equipment" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "equipment" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "equipment" TO app_user;

ALTER TABLE "supplier_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "supplier_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "supplier_items" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "supplier_items" TO app_user;

ALTER TABLE "purchase_order_lines" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "purchase_order_lines" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "purchase_order_lines" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "purchase_order_lines" TO app_user;

ALTER TABLE "spa_treatment_consumptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_treatment_consumptions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_treatment_consumptions" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_treatment_consumptions" TO app_user;
