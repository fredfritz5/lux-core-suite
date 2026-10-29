-- P2-02 safety closure (2026-10-30) — additive only; builds on 20261029120000_p2_02_approval_engine.
--
-- A provider call whose outcome is UNKNOWN (timeout, 5xx, dropped connection) may or may not have moved money. The request
-- therefore records `executionUncertain`: while true, a plain retry is refused and an uncertain request is never allowed to
-- lapse — it can only be resolved by reconciliation against the payment/provider record (never by guessing, never by a
-- blind second refund).

ALTER TABLE "approval_requests" ADD COLUMN "executionUncertain" BOOLEAN NOT NULL DEFAULT false;
-- When the latest execution attempt was claimed: an EXECUTING request older than the (configured) stale window is treated as
-- an interrupted attempt that needs reconciliation - it is never retried automatically.
ALTER TABLE "approval_requests" ADD COLUMN "executionStartedAt" TIMESTAMP(3);

CREATE OR REPLACE FUNCTION "approval_requests_transition_guard"() RETURNS trigger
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
        IF NEW."status" = 'EXPIRED' AND (OLD."executionStatus" NOT IN ('NOT_EXECUTED', 'EXECUTION_FAILED') OR OLD."executionUncertain") THEN
            RAISE EXCEPTION 'an approval being executed, or with an unresolved provider outcome, cannot expire' USING ERRCODE = '42501';
        END IF;
        IF NEW."executionStatus" IS DISTINCT FROM OLD."executionStatus" AND NOT (
               (OLD."executionStatus" = 'NOT_EXECUTED' AND NEW."executionStatus" = 'EXECUTING')
            OR (OLD."executionStatus" = 'EXECUTING' AND NEW."executionStatus" IN ('EXECUTED', 'EXECUTION_FAILED'))
            OR (OLD."executionStatus" = 'EXECUTION_FAILED' AND NEW."executionStatus" = 'EXECUTING')) THEN
            RAISE EXCEPTION 'invalid approval execution transition % -> %', OLD."executionStatus", NEW."executionStatus" USING ERRCODE = '42501';
        END IF;
        -- An unresolved provider outcome can only be cleared by leaving the failed state through reconciliation.
        IF OLD."executionUncertain" AND NOT NEW."executionUncertain" AND NEW."executionStatus" = 'EXECUTION_FAILED' AND OLD."executionStatus" = 'EXECUTION_FAILED' THEN
            RAISE EXCEPTION 'an uncertain outcome must be reconciled, not cleared' USING ERRCODE = '42501';
        END IF;
    ELSIF OLD."status" = 'PENDING' THEN
        IF NEW."executionStatus" IS DISTINCT FROM OLD."executionStatus" THEN
            RAISE EXCEPTION 'a pending approval cannot be executed' USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END
$$;
