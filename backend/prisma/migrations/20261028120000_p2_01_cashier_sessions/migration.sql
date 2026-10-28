-- P2-01 (shared cashier sessions, 2026-10-28) — additive only.
--
-- A cashier session is an ACCOUNTABILITY / RECONCILIATION layer over the existing payments. It never creates,
-- changes or reports payments as a second ledger: payments get ONE nullable write-once pointer to the session
-- that was open for the collecting cashier at the moment the payment row was created. Historical payments are
-- NOT backfilled (no evidence exists for them): they keep cashierSessionId = NULL forever.
-- Rollback = drop the column and the table (nothing else depends on them); previous code ignores both.

CREATE TYPE "CashierSessionStatus" AS ENUM ('OPEN', 'CLOSED');
CREATE TYPE "CashierDiscrepancyStatus" AS ENUM ('NONE', 'PENDING_REVIEW', 'REVIEWED');

CREATE TABLE "cashier_sessions" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  -- The outlet: one Business Unit at one property. Standalone units need no other unit installed.
  "businessUnitId" TEXT NOT NULL,
  -- The drawer / collection point inside that outlet ("MAIN", "Terrace till", "Bar counter 2"). One OPEN session per drawer.
  "collectionPoint" TEXT NOT NULL DEFAULT 'MAIN',
  "status" "CashierSessionStatus" NOT NULL DEFAULT 'OPEN',
  "version" INTEGER NOT NULL DEFAULT 0,
  "openedByStaffId" TEXT NOT NULL,
  "openedByUserId" TEXT NOT NULL,
  "openingFloat" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closedAt" TIMESTAMP(3),
  "closedByUserId" TEXT,
  "closeMode" TEXT,
  "closingNote" TEXT,
  "countedCash" DECIMAL(12,2),
  "expectedCash" DECIMAL(12,2),
  "cashVariance" DECIMAL(12,2),
  -- Immutable snapshot of the totals at close (by method, refunds, counts).
  "closingSummary" JSONB,
  "discrepancyStatus" "CashierDiscrepancyStatus" NOT NULL DEFAULT 'NONE',
  "reviewedByUserId" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  CONSTRAINT "cashier_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cashier_sessions_float_nonneg" CHECK ("openingFloat" >= 0),
  CONSTRAINT "cashier_sessions_point_nonempty" CHECK (length(btrim("collectionPoint")) > 0),
  -- OPEN rows carry no closing data; CLOSED rows carry all of it.
  CONSTRAINT "cashier_sessions_closed_consistent" CHECK (
    ("status" = 'OPEN' AND "closedAt" IS NULL AND "closedByUserId" IS NULL AND "countedCash" IS NULL AND "expectedCash" IS NULL AND "cashVariance" IS NULL AND "closeMode" IS NULL)
    OR
    ("status" = 'CLOSED' AND "closedAt" IS NOT NULL AND "closedByUserId" IS NOT NULL AND "countedCash" IS NOT NULL AND "expectedCash" IS NOT NULL AND "cashVariance" IS NOT NULL AND "closeMode" IN ('SELF', 'SUPERVISOR'))
  ),
  CONSTRAINT "cashier_sessions_counted_nonneg" CHECK ("countedCash" IS NULL OR "countedCash" >= 0),
  CONSTRAINT "cashier_sessions_variance_matches" CHECK ("cashVariance" IS NULL OR "cashVariance" = "countedCash" - "expectedCash"),
  CONSTRAINT "cashier_sessions_closed_after_open" CHECK ("closedAt" IS NULL OR "closedAt" >= "openedAt")
);

CREATE INDEX "cashier_sessions_tenantId_propertyId_businessUnitId_status_idx" ON "cashier_sessions"("tenantId", "propertyId", "businessUnitId", "status");
CREATE INDEX "cashier_sessions_tenantId_openedByStaffId_openedAt_idx" ON "cashier_sessions"("tenantId", "openedByStaffId", "openedAt");

-- Concurrency rules enforced by the database, not by application checks:
--   * at most ONE open session per drawer (a hand-over is close, then open);
--   * at most ONE open session per cashier (employee switching is explicit).
CREATE UNIQUE INDEX "cashier_sessions_one_open_per_drawer"
  ON "cashier_sessions"("tenantId", "propertyId", "businessUnitId", lower("collectionPoint")) WHERE "status" = 'OPEN';
CREATE UNIQUE INDEX "cashier_sessions_one_open_per_cashier"
  ON "cashier_sessions"("tenantId", "openedByStaffId") WHERE "status" = 'OPEN';

ALTER TABLE "cashier_sessions" ADD CONSTRAINT "cashier_sessions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cashier_sessions" ADD CONSTRAINT "cashier_sessions_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cashier_sessions" ADD CONSTRAINT "cashier_sessions_openedByStaffId_fkey" FOREIGN KEY ("openedByStaffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "cashier_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "cashier_sessions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "cashier_sessions" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "cashier_sessions" TO app_user;

-- Closed-session immutability: once CLOSED, the money, the identity of who opened/closed it, the snapshot and the
-- operating window can never change. Only the discrepancy REVIEW fields (and the version counter) may move, and
-- a closed session can never be reopened.
CREATE FUNCTION "cashier_sessions_immutability_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."status" = 'CLOSED' THEN
        IF NEW."status" IS DISTINCT FROM OLD."status"
           OR NEW."tenantId" IS DISTINCT FROM OLD."tenantId"
           OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
           OR NEW."businessUnitId" IS DISTINCT FROM OLD."businessUnitId"
           OR NEW."collectionPoint" IS DISTINCT FROM OLD."collectionPoint"
           OR NEW."openedByStaffId" IS DISTINCT FROM OLD."openedByStaffId"
           OR NEW."openedByUserId" IS DISTINCT FROM OLD."openedByUserId"
           OR NEW."openingFloat" IS DISTINCT FROM OLD."openingFloat"
           OR NEW."openedAt" IS DISTINCT FROM OLD."openedAt"
           OR NEW."closedAt" IS DISTINCT FROM OLD."closedAt"
           OR NEW."closedByUserId" IS DISTINCT FROM OLD."closedByUserId"
           OR NEW."closeMode" IS DISTINCT FROM OLD."closeMode"
           OR NEW."closingNote" IS DISTINCT FROM OLD."closingNote"
           OR NEW."countedCash" IS DISTINCT FROM OLD."countedCash"
           OR NEW."expectedCash" IS DISTINCT FROM OLD."expectedCash"
           OR NEW."cashVariance" IS DISTINCT FROM OLD."cashVariance"
           OR NEW."closingSummary" IS DISTINCT FROM OLD."closingSummary" THEN
            RAISE EXCEPTION 'a closed cashier session is immutable (only its discrepancy review may change)'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER "cashier_sessions_immutability_guard"
    BEFORE UPDATE ON "cashier_sessions"
    FOR EACH ROW EXECUTE FUNCTION "cashier_sessions_immutability_guard"();

-- Payment attribution: ONE nullable, write-once pointer. NULL means "no evidence of a cashier session" and stays NULL.
ALTER TABLE "payments" ADD COLUMN "cashierSessionId" TEXT;
CREATE INDEX "payments_cashierSessionId_idx" ON "payments"("cashierSessionId");
ALTER TABLE "payments" ADD CONSTRAINT "payments_cashierSessionId_fkey" FOREIGN KEY ("cashierSessionId") REFERENCES "cashier_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The guard: write-once (an attribution can never be moved or cleared — same rule as receivedByStaffId), the
-- session must be of the same tenant, property and Business Unit as the payment, and it must be OPEN at the
-- moment of attribution (a closed session can never gain a payment). FOR SHARE makes the check wait for a
-- concurrent close, so a payment can never slip into a session that is being closed.
CREATE FUNCTION "payments_cashier_session_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
DECLARE
    s RECORD;
BEGIN
    IF TG_OP = 'UPDATE' AND OLD."cashierSessionId" IS NOT NULL
       AND NEW."cashierSessionId" IS DISTINCT FROM OLD."cashierSessionId" THEN
        RAISE EXCEPTION 'payments.cashierSessionId is write-once and cannot be changed'
            USING ERRCODE = '42501';
    END IF;
    IF NEW."cashierSessionId" IS NOT NULL AND (TG_OP = 'INSERT' OR OLD."cashierSessionId" IS DISTINCT FROM NEW."cashierSessionId") THEN
        SELECT cs."tenantId", cs."propertyId", cs."businessUnitId", cs."status" INTO s
        FROM "cashier_sessions" cs WHERE cs."id" = NEW."cashierSessionId" FOR SHARE;
        IF NOT FOUND OR s."tenantId" <> NEW."tenantId" OR s."propertyId" <> NEW."propertyId" OR s."businessUnitId" <> NEW."businessUnitId" THEN
            RAISE EXCEPTION 'payments.cashierSessionId must reference a cashier session of the same tenant, property and business unit'
                USING ERRCODE = '23503';
        END IF;
        IF s."status" <> 'OPEN' THEN
            RAISE EXCEPTION 'a payment cannot be attributed to a closed cashier session'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER "payments_cashier_session_guard"
    BEFORE INSERT OR UPDATE OF "cashierSessionId" ON "payments"
    FOR EACH ROW EXECUTE FUNCTION "payments_cashier_session_guard"();
