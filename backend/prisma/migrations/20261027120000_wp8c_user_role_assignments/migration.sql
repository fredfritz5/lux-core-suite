-- WP-8C (scoped multi-role assignment, 2026-10-27) — additive only.
--
-- One new table, one new enum. Nothing existing is altered, dropped,
-- rewritten or backfilled: User.role remains every login's primary role
-- (dual-read), so every existing session, role and grant behaves exactly as
-- before. Rows here ADD branch-scoped authority; they never widen the
-- primary role. Rollback = drop the table/enum (no other object depends on it).

CREATE TYPE "RoleAssignmentStatus" AS ENUM ('ACTIVE', 'REVOKED');

CREATE TABLE "user_role_assignments" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "roleKey" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "businessUnitId" TEXT,
  "status" "RoleAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
  "source" TEXT NOT NULL DEFAULT 'MANUAL',
  "reason" TEXT,
  "grantedByUserId" TEXT,
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revokedByUserId" TEXT,
  "revokeReason" TEXT,
  CONSTRAINT "user_role_assignments_pkey" PRIMARY KEY ("id"),
  -- A revoked row must say when; an active row must not carry a revocation.
  CONSTRAINT "user_role_assignments_revocation_consistent"
    CHECK (("status" = 'REVOKED') = ("revokedAt" IS NOT NULL))
);

CREATE INDEX "user_role_assignments_tenantId_userId_status_idx" ON "user_role_assignments"("tenantId", "userId", "status");
CREATE INDEX "user_role_assignments_tenantId_propertyId_status_idx" ON "user_role_assignments"("tenantId", "propertyId", "status");

-- No duplicate effective grants: at most one ACTIVE row per
-- (user, role, branch, business unit). Revoked history rows are unconstrained.
CREATE UNIQUE INDEX "user_role_assignments_active_unique"
  ON "user_role_assignments"("userId", "roleKey", "propertyId", COALESCE("businessUnitId", ''))
  WHERE "status" = 'ACTIVE';

ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "user_role_assignments" ADD CONSTRAINT "user_role_assignments_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "user_role_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_role_assignments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "user_role_assignments" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "user_role_assignments" TO app_user;
