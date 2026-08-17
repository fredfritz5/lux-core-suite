-- ============================================================
-- Part 1: Business Unit Installation lifecycle — enabled -> status
-- ============================================================

CREATE TYPE "BusinessUnitInstallationStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DISABLED');

ALTER TABLE "business_unit_installations" ADD COLUMN "status" "BusinessUnitInstallationStatus" NOT NULL DEFAULT 'ACTIVE';

-- Preserve every existing tenant's real state exactly — enabled=true
-- becomes ACTIVE (Accommodation keeps working for every current tenant,
-- no behavior change), enabled=false (none exist today, but the toggle has
-- always allowed it) becomes DISABLED.
UPDATE "business_unit_installations" SET "status" = CASE WHEN "enabled" THEN 'ACTIVE'::"BusinessUnitInstallationStatus" ELSE 'DISABLED'::"BusinessUnitInstallationStatus" END;

ALTER TABLE "business_unit_installations" DROP COLUMN "enabled";

-- ============================================================
-- Part 2: Roles become data (Role table) instead of a fixed enum
-- ============================================================

CREATE TYPE "RoleScope" AS ENUM ('PLATFORM', 'ORGANIZATION', 'BUSINESS_UNIT');

CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" "RoleScope" NOT NULL,
    "businessUnitId" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "bypassesPermissionChecks" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "roles_tenantId_idx" ON "roles"("tenantId");
CREATE UNIQUE INDEX "roles_tenantId_key_key" ON "roles"("tenantId", "key");

ALTER TABLE "roles" ADD CONSTRAINT "roles_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "roles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "roles" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "roles"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "roles" TO app_user;

-- Backfill: every existing tenant gets the same 9 system roles the old
-- UserRole enum represented, as real rows — OWNER and AI_SERVICE flagged
-- bypassesPermissionChecks=true, replacing the inline
-- `role === "OWNER" || role === "AI_SERVICE"` string checks that used to
-- live in permissionService.ts with data. New tenants get these seeded by
-- application code at signup instead (see roleService.seedSystemRolesForTenant).
INSERT INTO "roles" ("id", "tenantId", "key", "name", "scope", "isSystem", "bypassesPermissionChecks", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.key),
       t.id, v.key, v.name, 'ORGANIZATION'::"RoleScope", true, v.bypass, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('OWNER', 'Owner', true),
  ('GM', 'General Manager', false),
  ('FRONT_DESK', 'Front Desk', false),
  ('HOUSEKEEPING', 'Housekeeping', false),
  ('KITCHEN', 'Kitchen', false),
  ('LAUNDRY', 'Laundry', false),
  ('SECURITY', 'Security', false),
  ('ACCOUNTING', 'Accounting', false),
  ('AI_SERVICE', 'AI Service Account', true)
) AS v(key, name, bypass)
ON CONFLICT ("tenantId", "key") DO NOTHING;

-- Now that every existing User.role / RolePermission.role value has a
-- matching Role row, the columns themselves can drop the closed enum type
-- and become plain text — enum-to-text is a safe, value-preserving cast
-- (each row keeps its exact current string label).
ALTER TABLE "users" ALTER COLUMN "role" TYPE TEXT;
ALTER TABLE "role_permissions" ALTER COLUMN "role" TYPE TEXT;

-- Nothing references the enum type as a column type anymore — safe to drop.
DROP TYPE "UserRole";
