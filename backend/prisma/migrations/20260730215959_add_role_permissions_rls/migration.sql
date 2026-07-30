-- role_permissions shipped without row-level security (an oversight from
-- when it was added) — every query in permissionService.ts happens to
-- filter by tenantId explicitly today, so this was never actually
-- exploitable, but it was the one tenant-owned table not backed by the
-- database-level guarantee every other table gets. Bringing it in line.
ALTER TABLE "role_permissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "role_permissions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "role_permissions"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "role_permissions" TO app_user;
