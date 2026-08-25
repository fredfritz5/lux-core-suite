-- Phase D1 (Property Context Security Enforcement) audit found 6 tables
-- with a tenantId column but no RLS policy at all — every other
-- tenant-owned table in this schema has one. Investigated each before
-- applying anything (per the "STOP before a destructive/risky change"
-- rule this project follows):
--
--   users       — NOT fixed here, deliberately skipped. authRoutes.ts's
--                 login handler queries `prisma.user.findUnique({ where:
--                 { email } })` directly against the raw client, before
--                 any tenant is known (that query IS how the tenant gets
--                 established) — RLS + FORCE would make every login
--                 return zero rows. email is globally unique, so this
--                 lookup can never leak a different user's row than the
--                 one requested regardless of RLS; the gap here is
--                 defense-in-depth only, not a live isolation hole.
--   event_log   — NOT fixed here, deliberately skipped. The transactional
--                 outbox dispatcher (shared/events/dispatcher.ts) polls
--                 this table across every tenant with no tenant context
--                 at all, by design (it's the thing that fans events out
--                 to Redis Streams for every tenant) — RLS + FORCE would
--                 silently stop all outbox processing platform-wide.
--
-- The remaining 4 are safe: nothing in the codebase queries them outside
-- withTenant() (verified by grep before writing this migration), so they
-- get the same standard policy as every other table.
ALTER TABLE "guest_service_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "guest_service_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "guest_service_requests"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "guest_service_requests" TO app_user;

ALTER TABLE "menu_item_option_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_item_option_groups" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "menu_item_option_groups"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "menu_item_option_groups" TO app_user;

ALTER TABLE "menu_item_options" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "menu_item_options" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "menu_item_options"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "menu_item_options" TO app_user;

ALTER TABLE "kitchen_order_item_options" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kitchen_order_item_options" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "kitchen_order_item_options"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "kitchen_order_item_options" TO app_user;
