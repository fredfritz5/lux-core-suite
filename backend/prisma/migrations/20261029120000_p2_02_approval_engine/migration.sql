-- P2-02 (shared approval engine, 2026-10-29) — additive only.
--
-- An approval is PERMISSION TO ATTEMPT a controlled operation, never proof that the operation happened. The request row
-- therefore keeps two independent state machines: the DECISION (status) and the EXECUTION outcome (executionStatus).
-- Nothing here touches money: the operation itself still runs through its own authoritative service.
-- Rollback = drop the three tables, the functions and the enums; no existing table is altered, so old code is unaffected.

CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED');
CREATE TYPE "ApprovalExecutionStatus" AS ENUM ('NOT_EXECUTED', 'EXECUTING', 'EXECUTED', 'EXECUTION_FAILED');
CREATE TYPE "ApprovalDirectExecution" AS ENUM ('ALLOW', 'REQUIRE_APPROVAL');
CREATE TYPE "ApprovalPolicyStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- ------------------------------------------------------------------------------------------------ policies
-- Configurable, business-owned. No row exists by default and NO amounts are seeded: with no matching policy the
-- operation keeps behaving exactly as before (its existing permission checks). A policy never grants authority; it can
-- only (a) require that an operation in its scope goes through approval, and (b) set how long an approval stays valid.
CREATE TABLE "approval_policies" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "operationType" TEXT NOT NULL,
  "propertyId" TEXT,
  "businessUnitId" TEXT,
  -- Applicability band on the request amount; NULL = unbounded on that side (never "unlimited authority").
  "minAmount" DECIMAL(12,2),
  "maxAmount" DECIMAL(12,2),
  "directExecution" "ApprovalDirectExecution" NOT NULL DEFAULT 'ALLOW',
  "expiresAfterHours" INTEGER,
  "status" "ApprovalPolicyStatus" NOT NULL DEFAULT 'ACTIVE',
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" TEXT NOT NULL,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "approval_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "approval_policies_amounts_valid" CHECK (("minAmount" IS NULL OR "minAmount" >= 0) AND ("maxAmount" IS NULL OR "maxAmount" >= 0) AND ("minAmount" IS NULL OR "maxAmount" IS NULL OR "maxAmount" >= "minAmount")),
  CONSTRAINT "approval_policies_hours_valid" CHECK ("expiresAfterHours" IS NULL OR ("expiresAfterHours" > 0 AND "expiresAfterHours" <= 8760))
);
CREATE INDEX "approval_policies_tenantId_operationType_status_idx" ON "approval_policies"("tenantId", "operationType", "status");
ALTER TABLE "approval_policies" ADD CONSTRAINT "approval_policies_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approval_policies" ADD CONSTRAINT "approval_policies_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approval_policies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "approval_policies" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "approval_policies" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "approval_policies" TO app_user;

-- ------------------------------------------------------------------------------------------------ requests
CREATE TABLE "approval_requests" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT,
  "businessUnitId" TEXT,
  "operationType" TEXT NOT NULL,
  "subjectType" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "requestedByUserId" TEXT NOT NULL,
  "requestedByStaffId" TEXT,
  "reason" TEXT NOT NULL,
  "amount" DECIMAL(12,2),
  "currency" TEXT,
  -- Facts about the subject at request time (e.g. amount, method, status); re-checked at execution.
  "subjectSnapshot" JSONB,
  "policyId" TEXT,
  "policyVersion" INTEGER,
  "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
  "version" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "decidedAt" TIMESTAMP(3),
  "decidedByUserId" TEXT,
  "decisionNote" TEXT,
  "expiredAt" TIMESTAMP(3),
  "executionStatus" "ApprovalExecutionStatus" NOT NULL DEFAULT 'NOT_EXECUTED',
  "executionAttempts" INTEGER NOT NULL DEFAULT 0,
  "executedAt" TIMESTAMP(3),
  "executedByUserId" TEXT,
  "executionError" TEXT,
  "resultResourceId" TEXT,
  CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "approval_requests_amount_nonneg" CHECK ("amount" IS NULL OR "amount" >= 0),
  CONSTRAINT "approval_requests_reason_nonempty" CHECK (length(btrim("reason")) > 0),
  CONSTRAINT "approval_requests_decision_consistent" CHECK (
    ("status" = 'PENDING' AND "decidedAt" IS NULL AND "decidedByUserId" IS NULL AND "expiredAt" IS NULL)
    OR ("status" IN ('APPROVED', 'REJECTED', 'CANCELLED') AND "decidedAt" IS NOT NULL AND "decidedByUserId" IS NOT NULL)
    OR ("status" = 'EXPIRED' AND "expiredAt" IS NOT NULL)
  ),
  -- Maker-checker at the data layer: whoever approves or rejects is never the requester.
  CONSTRAINT "approval_requests_no_self_decision" CHECK ("status" NOT IN ('APPROVED', 'REJECTED') OR "decidedByUserId" <> "requestedByUserId"),
  -- Only an approved request has anything to execute; execution outcome fields are consistent.
  CONSTRAINT "approval_requests_execution_after_approval" CHECK ("executionStatus" = 'NOT_EXECUTED' OR "decidedAt" IS NOT NULL),
  CONSTRAINT "approval_requests_executed_consistent" CHECK ("executionStatus" <> 'EXECUTED' OR ("executedAt" IS NOT NULL AND "executedByUserId" IS NOT NULL AND "status" = 'APPROVED'))
);
CREATE INDEX "approval_requests_tenantId_status_idx" ON "approval_requests"("tenantId", "status", "createdAt");
CREATE INDEX "approval_requests_tenantId_requestedByUserId_idx" ON "approval_requests"("tenantId", "requestedByUserId", "createdAt");
CREATE INDEX "approval_requests_tenantId_subject_idx" ON "approval_requests"("tenantId", "operationType", "subjectType", "subjectId");

-- At most ONE live request per subject and operation: a request is live while it is pending, or approved and not yet
-- successfully executed. A repeated request therefore cannot create a second approval for the same operation.
CREATE UNIQUE INDEX "approval_requests_one_live_per_subject"
  ON "approval_requests"("tenantId", "operationType", "subjectType", "subjectId")
  WHERE "status" = 'PENDING' OR ("status" = 'APPROVED' AND "executionStatus" <> 'EXECUTED');

ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approval_requests" ADD CONSTRAINT "approval_requests_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "approval_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "approval_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "approval_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "approval_requests" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "approval_requests" TO app_user;

-- Transition guard. Identity of the request never changes. A rejected / cancelled / expired / executed request is
-- frozen. A pending request may be decided exactly once. An approved request may only move through the execution
-- machine (NOT_EXECUTED -> EXECUTING -> EXECUTED | EXECUTION_FAILED -> EXECUTING ...) or lapse to EXPIRED while it has
-- not executed. The decision (who/when/why) is write-once.
CREATE FUNCTION "approval_requests_transition_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."tenantId" IS DISTINCT FROM OLD."tenantId"
       OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
       OR NEW."businessUnitId" IS DISTINCT FROM OLD."businessUnitId"
       OR NEW."operationType" IS DISTINCT FROM OLD."operationType"
       OR NEW."subjectType" IS DISTINCT FROM OLD."subjectType"
       OR NEW."subjectId" IS DISTINCT FROM OLD."subjectId"
       OR NEW."requestedByUserId" IS DISTINCT FROM OLD."requestedByUserId"
       OR NEW."requestedByStaffId" IS DISTINCT FROM OLD."requestedByStaffId"
       OR NEW."reason" IS DISTINCT FROM OLD."reason"
       OR NEW."amount" IS DISTINCT FROM OLD."amount"
       OR NEW."currency" IS DISTINCT FROM OLD."currency"
       OR NEW."subjectSnapshot" IS DISTINCT FROM OLD."subjectSnapshot"
       OR NEW."policyId" IS DISTINCT FROM OLD."policyId"
       OR NEW."policyVersion" IS DISTINCT FROM OLD."policyVersion"
       OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
       OR NEW."expiresAt" IS DISTINCT FROM OLD."expiresAt" THEN
        RAISE EXCEPTION 'an approval request''s identity and snapshot are immutable' USING ERRCODE = '42501';
    END IF;

    IF OLD."status" IN ('REJECTED', 'CANCELLED', 'EXPIRED') THEN
        RAISE EXCEPTION 'a % approval request is final and cannot change', OLD."status" USING ERRCODE = '42501';
    END IF;

    IF OLD."status" = 'APPROVED' THEN
        IF OLD."executionStatus" = 'EXECUTED' THEN
            RAISE EXCEPTION 'an executed approval request is final and cannot change' USING ERRCODE = '42501';
        END IF;
        IF NEW."decidedAt" IS DISTINCT FROM OLD."decidedAt"
           OR NEW."decidedByUserId" IS DISTINCT FROM OLD."decidedByUserId"
           OR NEW."decisionNote" IS DISTINCT FROM OLD."decisionNote" THEN
            RAISE EXCEPTION 'an approval decision is write-once' USING ERRCODE = '42501';
        END IF;
        IF NEW."status" NOT IN ('APPROVED', 'EXPIRED') THEN
            RAISE EXCEPTION 'an approved request cannot be re-decided' USING ERRCODE = '42501';
        END IF;
        IF NEW."status" = 'EXPIRED' AND OLD."executionStatus" NOT IN ('NOT_EXECUTED', 'EXECUTION_FAILED') THEN
            RAISE EXCEPTION 'an approval being executed cannot expire' USING ERRCODE = '42501';
        END IF;
        IF NEW."executionStatus" IS DISTINCT FROM OLD."executionStatus" AND NOT (
               (OLD."executionStatus" = 'NOT_EXECUTED' AND NEW."executionStatus" = 'EXECUTING')
            OR (OLD."executionStatus" = 'EXECUTING' AND NEW."executionStatus" IN ('EXECUTED', 'EXECUTION_FAILED'))
            OR (OLD."executionStatus" = 'EXECUTION_FAILED' AND NEW."executionStatus" = 'EXECUTING')) THEN
            RAISE EXCEPTION 'invalid approval execution transition % -> %', OLD."executionStatus", NEW."executionStatus" USING ERRCODE = '42501';
        END IF;
    ELSIF OLD."status" = 'PENDING' THEN
        IF NEW."executionStatus" IS DISTINCT FROM OLD."executionStatus" THEN
            RAISE EXCEPTION 'a pending approval cannot be executed' USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER "approval_requests_transition_guard"
    BEFORE UPDATE ON "approval_requests"
    FOR EACH ROW EXECUTE FUNCTION "approval_requests_transition_guard"();

-- ------------------------------------------------------------------------------------------------ history
CREATE TABLE "approval_events" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "approvalRequestId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorUserId" TEXT,
  "note" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "approval_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "approval_events_approvalRequestId_createdAt_idx" ON "approval_events"("approvalRequestId", "createdAt");
ALTER TABLE "approval_events" ADD CONSTRAINT "approval_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "approval_events" ADD CONSTRAINT "approval_events_approvalRequestId_fkey" FOREIGN KEY ("approvalRequestId") REFERENCES "approval_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "approval_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "approval_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "approval_events" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "approval_events" TO app_user;

CREATE FUNCTION "approval_events_no_update"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'approval history is append-only' USING ERRCODE = '42501';
END
$$;
CREATE TRIGGER "approval_events_no_update"
    BEFORE UPDATE ON "approval_events"
    FOR EACH ROW EXECUTE FUNCTION "approval_events_no_update"();
