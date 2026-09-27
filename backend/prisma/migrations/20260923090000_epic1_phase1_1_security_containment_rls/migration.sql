-- Phase 1.1 Security Containment (C1) — the workforce-foundation
-- (20260831080000) and inventory-depth (20260831090000) migrations
-- created work_assignments/staff_skills/staff_certifications/
-- staff_availability/inventory_batches but never gave them the standard
-- tenant_isolation RLS policy or the app_user GRANT every other
-- tenant-owned table has — same class of gap 20260911060000 closed for
-- 7 other tables, reproduced here live: relrowsecurity was false and
-- app_user had zero grants on all five tables (verified against the
-- local dev database before writing this migration). All five have a
-- direct tenantId column, so this follows the established
-- tenant_isolation policy shape exactly rather than inventing a second
-- pattern — no new architecture, no denormalization.
ALTER TABLE "work_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "work_assignments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "work_assignments" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "work_assignments" TO app_user;

ALTER TABLE "staff_skills" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_skills" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "staff_skills" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "staff_skills" TO app_user;

ALTER TABLE "staff_certifications" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_certifications" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "staff_certifications" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "staff_certifications" TO app_user;

ALTER TABLE "staff_availability" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_availability" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "staff_availability" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "staff_availability" TO app_user;

ALTER TABLE "inventory_batches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_batches" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "inventory_batches" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "inventory_batches" TO app_user;
