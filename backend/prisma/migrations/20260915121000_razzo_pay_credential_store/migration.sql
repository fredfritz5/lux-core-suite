-- Razzo Pay integration (2026-09-15) — a single-row, platform-global
-- credential store (the shared "Razzo Stay" merchant account, not
-- per-tenant data). Deliberately no RLS here, same reasoning as the
-- "users"/"event_log" gap documented in
-- 20260825090000_property_boundary_rls_gaps: this table has no
-- tenantId at all and is read by razzoPayClient.ts via the plain
-- (non-tenant-scoped) prisma client, before any tenant context exists.
-- Still needs the ordinary table-level GRANT though — RLS and GRANT
-- are separate mechanisms; skipping RLS doesn't imply app_user can
-- touch the table at all without this.
CREATE TABLE "razzo_pay_credentials" (
  "id" TEXT NOT NULL,
  "accessToken" TEXT,
  "accessTokenExpiresAt" TIMESTAMP(3),
  "refreshToken" TEXT NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "razzo_pay_credentials_pkey" PRIMARY KEY ("id")
);

GRANT SELECT, INSERT, UPDATE, DELETE ON "razzo_pay_credentials" TO app_user;
