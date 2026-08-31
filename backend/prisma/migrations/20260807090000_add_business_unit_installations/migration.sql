-- CreateTable: which Business Units an Organization (Tenant) has turned
-- on. Attaches to tenants only — no propertyId anywhere on this table,
-- by design: a Business Unit is something an Organization runs, not
-- something a Property has.
CREATE TABLE "business_unit_installations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "businessUnitId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "settings" JSONB,
    "installedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_unit_installations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "business_unit_installations_tenantId_idx" ON "business_unit_installations"("tenantId");

CREATE UNIQUE INDEX "business_unit_installations_tenantId_businessUnitId_key" ON "business_unit_installations"("tenantId", "businessUnitId");

ALTER TABLE "business_unit_installations" ADD CONSTRAINT "business_unit_installations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "business_unit_installations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "business_unit_installations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "business_unit_installations"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "business_unit_installations" TO app_user;

-- Backfill: every EXISTING tenant already has "accommodation" — that's
-- literally everything the platform did before this migration. Seeding
-- it as an explicit installed+enabled row changes zero real behavior on
-- its own (Accommodation's routes are still reachable exactly as
-- before); it just makes that fact a real, queryable record instead of
-- an unstated assumption. New tenants from here on get seeded by
-- application code at signup instead (see businessUnitService.ts).
--
-- Deployment gap-closure — the row-level security policy just created
-- above requires app.current_tenant_id to already equal the row's own
-- tenantId, which a plain migration connection never sets (that's a
-- withTenant()-only thing, and this is raw SQL, not the app). A single
-- bulk INSERT across every tenant at once only ever "worked" by
-- coincidence, on a database with zero existing tenants to backfill in
-- the first place — running this against a real database with real
-- tenants surfaced the actual gap. Fixed with a per-tenant loop that
-- sets the session's tenant context to each tenant's own id immediately
-- before inserting that tenant's own row, satisfying the policy exactly
-- the same way the app's own withTenant() wrapper does at runtime.
DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN SELECT id FROM "tenants" LOOP
    PERFORM set_config('app.current_tenant_id', t.id, true);
    INSERT INTO "business_unit_installations" ("id", "tenantId", "businessUnitId", "enabled", "installedAt")
    VALUES (md5(random()::text || clock_timestamp()::text || t.id), t.id, 'accommodation', true, now())
    ON CONFLICT ("tenantId", "businessUnitId") DO NOTHING;
  END LOOP;
END $$;
