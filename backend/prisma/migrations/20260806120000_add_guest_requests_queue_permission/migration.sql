-- No schema change here — "guest_requests_queue" is a permission resource
-- key (see permissionCatalog.ts), not a database column or table. This
-- migration only backfills the new default grant for existing tenants,
-- same reasoning as the maintenance_report/maintenance_manage backfill in
-- 20260730212309_add_maintenance_tasks: new tenants get this from
-- seedDefaultPermissionsForTenant at signup instead.
INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.role || v.resource),
       t.id, v.role::"UserRole", v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('GM','guest_requests_queue'),
  ('FRONT_DESK','guest_requests_queue')
) AS v(role, resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
