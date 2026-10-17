-- WP-8B (operational accountability, 2026-10-16) — MIG-01 (audit_logs) and
-- MIG-02 (payments.receivedByStaffId) from the WP-8 roadmap. Purely
-- additive: one new table, two new enum types, one new nullable column, no
-- backfill, no change to any existing row, policy or grant.
--
-- Hand-trimmed, same discipline as every migration since Phase 1.1: the
-- CREATE TYPE / CREATE TABLE / ADD COLUMN / CREATE INDEX / ADD FOREIGN KEY
-- statements below are copied verbatim from `npm run db:migrate:diff`
-- (working tree vs the verified disposable shadow), which also emitted the
-- known, unrelated FK/index-name drift (DropForeignKey/AddForeignKey/
-- RenameForeignKey/RenameIndex across ~55 other tables) that this package
-- must not touch. Everything after the "security" marker is hand-written:
-- Prisma does not model CHECK constraints, RLS, grants or triggers.

-- CreateEnum
CREATE TYPE "AuditActorType" AS ENUM ('STAFF_USER', 'GUEST', 'PUBLIC', 'SYSTEM', 'PAYMENT_PROVIDER');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'DENIED', 'FAILED');

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "receivedByStaffId" TEXT;

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT,
    "businessUnitId" TEXT,
    "actorType" "AuditActorType" NOT NULL,
    "actorUserId" TEXT,
    "actorStaffId" TEXT,
    "actorGuestId" TEXT,
    "actorRole" TEXT,
    "actorLabel" TEXT,
    "action" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT,
    "outcome" "AuditOutcome" NOT NULL DEFAULT 'SUCCESS',
    "changes" JSONB,
    "metadata" JSONB,
    "reason" TEXT,
    "requestId" TEXT,
    "sessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_logs_tenantId_createdAt_idx" ON "audit_logs"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_tenantId_propertyId_createdAt_idx" ON "audit_logs"("tenantId", "propertyId", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_tenantId_resourceType_resourceId_idx" ON "audit_logs"("tenantId", "resourceType", "resourceId");

-- CreateIndex
CREATE INDEX "audit_logs_tenantId_action_createdAt_idx" ON "audit_logs"("tenantId", "action", "createdAt");

-- CreateIndex
CREATE INDEX "audit_logs_tenantId_actorUserId_createdAt_idx" ON "audit_logs"("tenantId", "actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "payments_tenantId_receivedByStaffId_idx" ON "payments"("tenantId", "receivedByStaffId");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_receivedByStaffId_fkey" FOREIGN KEY ("receivedByStaffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ===================================================================== security
--
-- 1. Actor categories are explicit and cannot be faked into a person.
--    Only a STAFF_USER row may carry a user/staff identity; only a GUEST row
--    may carry a guest id; SYSTEM, PUBLIC and PAYMENT_PROVIDER rows carry no
--    person identity at all. An automated action can therefore never be
--    stored as if a staff member performed it.
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_shape_check" CHECK (
    ("actorType" = 'STAFF_USER' AND "actorUserId" IS NOT NULL AND "actorGuestId" IS NULL)
    OR ("actorType" = 'GUEST' AND "actorGuestId" IS NOT NULL AND "actorUserId" IS NULL AND "actorStaffId" IS NULL)
    OR ("actorType" IN ('SYSTEM', 'PUBLIC', 'PAYMENT_PROVIDER') AND "actorUserId" IS NULL AND "actorStaffId" IS NULL AND "actorGuestId" IS NULL)
);

-- 2. Tenant isolation. FORCE so it applies to the table owner's sessions
--    too (the migration role keeps BYPASSRLS for data migrations, as on
--    every table). Separate SELECT and INSERT policies, and deliberately NO
--    UPDATE or DELETE policy: even if UPDATE/DELETE were ever granted by
--    mistake, RLS would expose zero rows to them for app_user.
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_logs_tenant_read ON "audit_logs" FOR SELECT USING ("tenantId" = current_setting('app.current_tenant_id', true));
CREATE POLICY audit_logs_tenant_append ON "audit_logs" FOR INSERT WITH CHECK ("tenantId" = current_setting('app.current_tenant_id', true));

-- 3. Privileges: append + read only. The cluster's default privileges give
--    app_user SELECT, INSERT, UPDATE, DELETE on every table the migration
--    role creates (docker/init-hc), so they are revoked explicitly here
--    rather than relying on the usual GRANT pattern.
REVOKE ALL ON "audit_logs" FROM PUBLIC;
REVOKE ALL ON "audit_logs" FROM app_user;
GRANT SELECT, INSERT ON "audit_logs" TO app_user;

-- 4. Append-only trigger: rejects UPDATE, DELETE and TRUNCATE for every role
--    (privileges alone would not stop the table owner), and stamps
--    createdAt with the database clock at insert so no caller can backdate
--    or forward-date an entry. Limitation (documented, not hidden): the
--    table owner or a superuser can still DISABLE this trigger. This is
--    access control, not cryptographic tamper-evidence.
CREATE FUNCTION "audit_logs_append_only_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW."createdAt" := timezone('UTC', now());
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'audit_logs is append-only: % is not permitted', TG_OP
        USING ERRCODE = '42501';
END
$$;

CREATE TRIGGER "audit_logs_append_only_row"
    BEFORE INSERT OR UPDATE OR DELETE ON "audit_logs"
    FOR EACH ROW EXECUTE FUNCTION "audit_logs_append_only_guard"();

CREATE TRIGGER "audit_logs_append_only_truncate"
    BEFORE TRUNCATE ON "audit_logs"
    FOR EACH STATEMENT EXECUTE FUNCTION "audit_logs_append_only_guard"();

-- 5. Payment receiver guard. The foreign key above only proves the staff id
--    exists somewhere; this proves it belongs to the payment's own tenant
--    (a cross-tenant id is rejected even if application code were wrong),
--    and makes the attribution write-once: once a receiver is recorded it
--    can never be replaced or cleared, so a later provider callback, status
--    change or any other update cannot rewrite who took the money. Fires
--    only when the column is part of the INSERT or of an UPDATE's SET list,
--    so ordinary status updates pay nothing for it. Runs as the invoking
--    role: under app_user, RLS on staff already hides other tenants' rows,
--    and the explicit tenantId comparison covers BYPASSRLS roles too.
CREATE FUNCTION "payments_receiver_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD."receivedByStaffId" IS NOT NULL
       AND NEW."receivedByStaffId" IS DISTINCT FROM OLD."receivedByStaffId" THEN
        RAISE EXCEPTION 'payments.receivedByStaffId is write-once and cannot be changed'
            USING ERRCODE = '42501';
    END IF;
    IF NEW."receivedByStaffId" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "staff" s
        WHERE s."id" = NEW."receivedByStaffId" AND s."tenantId" = NEW."tenantId"
    ) THEN
        RAISE EXCEPTION 'payments.receivedByStaffId must reference a staff member of the same tenant'
            USING ERRCODE = '23503';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER "payments_receiver_guard"
    BEFORE INSERT OR UPDATE OF "receivedByStaffId" ON "payments"
    FOR EACH ROW EXECUTE FUNCTION "payments_receiver_guard"();
