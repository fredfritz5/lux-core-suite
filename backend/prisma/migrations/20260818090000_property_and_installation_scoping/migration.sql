-- ============================================================
-- Platform Consolidation Phase B: Property restoration and
-- Property <-> Business Unit installation scoping.
--
-- Part 1: Property gets real fields (address/phone/email/status) instead
-- of just a name. All additive/nullable (status has a DEFAULT), zero
-- migration risk to existing rows.
-- ============================================================

CREATE TYPE "PropertyStatus" AS ENUM ('ACTIVE', 'INACTIVE');

ALTER TABLE "properties"
  ADD COLUMN "address" TEXT,
  ADD COLUMN "phone" TEXT,
  ADD COLUMN "email" TEXT,
  ADD COLUMN "status" "PropertyStatus" NOT NULL DEFAULT 'ACTIVE';

-- ============================================================
-- Part 2: BusinessUnitInstallation becomes property-aware.
--
-- propertyId is nullable with a strict two-mode meaning: NULL = installed
-- tenant-wide (today's only mode, unchanged for every existing row);
-- set = installed at exactly that one property. The two modes never
-- implicitly merge. Postgres treats NULL as distinct in a unique index,
-- so replacing the old 2-column unique constraint with a 3-column one
-- (including propertyId) would, by itself, allow multiple tenant-wide
-- rows for the same unit — a partial unique index (WHERE propertyId IS
-- NULL) closes that gap and preserves "at most one tenant-wide install
-- per unit," exactly as the old 2-column constraint guaranteed.
-- ============================================================

ALTER TABLE "business_unit_installations" ADD COLUMN "propertyId" TEXT;

ALTER TABLE "business_unit_installations"
  ADD CONSTRAINT "business_unit_installations_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DROP INDEX "business_unit_installations_tenantId_businessUnitId_key";

CREATE UNIQUE INDEX "business_unit_installations_tenantId_businessUnitId_propertyId_key"
  ON "business_unit_installations"("tenantId", "businessUnitId", "propertyId");

CREATE UNIQUE INDEX "business_unit_installations_tenant_wide_key"
  ON "business_unit_installations"("tenantId", "businessUnitId")
  WHERE "propertyId" IS NULL;

CREATE INDEX "business_unit_installations_propertyId_idx" ON "business_unit_installations"("propertyId");
