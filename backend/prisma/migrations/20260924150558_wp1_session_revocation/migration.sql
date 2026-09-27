-- WP-1 (session/token revocation, 2026-09-24) — the missing piece Phase 3's
-- gap analysis identified (MP-2): authentication was pure stateless JWT
-- verification with no server-side record of whether a specific issued
-- session should still work, which is exactly what let a terminated
-- employee keep using an already-issued token until its natural 8h expiry.
--
-- Hand-written rather than taken verbatim from `prisma migrate dev`'s own
-- output: this schema change was generated alongside unrelated pre-existing
-- schema drift from other in-progress uncommitted work (FK/index renames
-- across ~25 unrelated tables) that this phase must not touch — same
-- discipline as the Phase 1.1 RLS migration. Only the CREATE TABLE/INDEX/
-- FK statements below, for the new `sessions` table itself, are included.
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sessions_tenantId_idx" ON "sessions"("tenantId");

CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

ALTER TABLE "sessions" ADD CONSTRAINT "sessions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Same tenant_isolation RLS policy every other tenant-owned table in this
-- schema has (see 20260923090000's own precedent). Session is looked up
-- only after a JWT's own signed tenantId claim has already been decoded —
-- the same trust boundary User.role already relies on for the life of a
-- request (see authMiddleware.ts) — so every lookup goes through
-- withTenant() and gets real RLS, not an exception carved out for this
-- table.
ALTER TABLE "sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sessions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "sessions" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "sessions" TO app_user;
