-- Fixes a gap in the previous migration (20260806150000_add_inventory):
-- Accounting was granted inventory_manage but not inventory_report, and
-- the Inventory nav entry is gated by inventory_report (the low-bar
-- resource, same pattern Maintenance uses) — without this, Accounting
-- would have had real permission to manage inventory but no way to reach
-- the page at all. Every role with *_manage on this module also carries
-- *_report, matching how GM has been granted both for every module.
INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || 'inventory_report'),
       t.id, 'ACCOUNTING'::"UserRole", 'inventory_report', now()
FROM "tenants" t
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
