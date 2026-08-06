-- No schema change — "concierge" and "finance" are permission resource
-- keys (see permissionCatalog.ts), same reasoning as
-- 20260806120000_add_guest_requests_queue_permission. This backfills the
-- new default grants for existing tenants; new tenants get them from
-- seedDefaultPermissionsForTenant at signup instead.
INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.role || v.resource),
       t.id, v.role::"UserRole", v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('GM','concierge'), ('GM','finance'),
  ('FRONT_DESK','concierge'),
  ('ACCOUNTING','finance')
) AS v(role, resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
