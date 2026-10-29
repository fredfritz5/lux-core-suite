-- P2-04 unified receipts (2026-10-31) — additive only; ordered after 20261030170000_p2_02_policy_reference_guard.
--
-- A receipt is an immutable SNAPSHOT certifying ONE completed payment (or, for a refund, a linked REFUND_NOTE that points at
-- the original receipt). Nothing is ever edited or deleted: a refund adds a note, it does not rewrite the receipt. There is no
-- second ledger - the payments table stays the only record of money. Not a fiscal (eTIMS) invoice; the snapshot says so.
-- Receipts are never created for historical payments by this migration (no backfill).

CREATE TABLE "receipt_sequences" (
  "propertyId" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "lastNumber" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "receipt_sequences_pkey" PRIMARY KEY ("propertyId"),
  CONSTRAINT "receipt_sequences_nonneg" CHECK ("lastNumber" >= 0)
);
ALTER TABLE "receipt_sequences" ADD CONSTRAINT "receipt_sequences_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt_sequences" ADD CONSTRAINT "receipt_sequences_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt_sequences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "receipt_sequences" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "receipt_sequences" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE ON "receipt_sequences" TO app_user;
REVOKE DELETE, TRUNCATE ON "receipt_sequences" FROM app_user;

CREATE TABLE "receipts" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "businessUnitId" TEXT NOT NULL,
  "paymentId" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'RECEIPT',
  "sequenceNumber" INTEGER NOT NULL,
  "receiptNumber" TEXT NOT NULL,
  "originalReceiptId" TEXT,
  "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "issuedByUserId" TEXT,
  "amount" DECIMAL(10,2) NOT NULL,
  "method" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  CONSTRAINT "receipts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "receipts_kind_valid" CHECK ("kind" IN ('RECEIPT', 'REFUND_NOTE')),
  CONSTRAINT "receipts_note_links_original" CHECK (("kind" = 'REFUND_NOTE') = ("originalReceiptId" IS NOT NULL)),
  CONSTRAINT "receipts_amount_positive" CHECK ("amount" > 0)
);
-- Idempotent issuance: one receipt and at most one refund note per payment, and a gap-free per-property sequence.
CREATE UNIQUE INDEX "receipts_paymentId_kind_key" ON "receipts"("paymentId", "kind");
CREATE UNIQUE INDEX "receipts_propertyId_sequenceNumber_key" ON "receipts"("propertyId", "sequenceNumber");
CREATE INDEX "receipts_tenantId_propertyId_businessUnitId_issuedAt_idx" ON "receipts"("tenantId", "propertyId", "businessUnitId", "issuedAt");
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipts" ADD CONSTRAINT "receipts_originalReceiptId_fkey" FOREIGN KEY ("originalReceiptId") REFERENCES "receipts"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "receipts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "receipts" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT ON "receipts" TO app_user;
REVOKE UPDATE, DELETE, TRUNCATE ON "receipts" FROM app_user;

CREATE TABLE "receipt_events" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "receiptId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorUserId" TEXT,
  "channel" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "receipt_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "receipt_events_action_valid" CHECK ("action" IN ('ISSUED', 'PRINTED', 'REPRINTED', 'DOWNLOADED'))
);
CREATE INDEX "receipt_events_receiptId_createdAt_idx" ON "receipt_events"("receiptId", "createdAt");
ALTER TABLE "receipt_events" ADD CONSTRAINT "receipt_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt_events" ADD CONSTRAINT "receipt_events_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "receipts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "receipt_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "receipt_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "receipt_events" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT ON "receipt_events" TO app_user;
REVOKE UPDATE, DELETE, TRUNCATE ON "receipt_events" FROM app_user;

-- Defence in depth beyond privileges: no UPDATE ever, and no direct DELETE (rows only disappear with their tenant, property
-- or payment through a foreign-key cascade, which runs one trigger level deeper).
CREATE FUNCTION "receipt_trail_immutable"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'receipts and their history are immutable' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'DELETE' AND pg_trigger_depth() <= 1 THEN
        RAISE EXCEPTION 'receipts and their history cannot be deleted directly' USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
END
$$;
CREATE TRIGGER "receipts_immutable" BEFORE UPDATE OR DELETE ON "receipts" FOR EACH ROW EXECUTE FUNCTION "receipt_trail_immutable"();
CREATE TRIGGER "receipt_events_immutable" BEFORE UPDATE OR DELETE ON "receipt_events" FOR EACH ROW EXECUTE FUNCTION "receipt_trail_immutable"();
