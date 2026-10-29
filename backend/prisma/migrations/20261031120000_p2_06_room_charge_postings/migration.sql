-- P2-06 shared charge-to-room (2026-10-31) — additive only; ordered after 20261031110000_p2_05_operational_notifications.
--
-- The guest folio stays COMPUTED from the source sales (an order linked to a stay by reservationId is a folio charge) - this is
-- not a parallel ledger of money. A posting is the auditable LINK between a source sale (restaurant / bar / coffee-shop
-- order) and the guest stay it was charged to: who posted it, when, the amount that was reconciled, and, if it was undone,
-- who reversed it and why. It also carries the idempotency key and enforces "a sale is charged to at most one stay at a time".
-- No posting is created for any existing order (no backfill).

CREATE TABLE "room_charge_postings" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  -- the SOURCE Business Unit: a restaurant sale charged to a room stays restaurant revenue
  "businessUnitId" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "sourceId" TEXT NOT NULL,
  "reservationId" TEXT NOT NULL,
  "roomId" TEXT,
  "amount" DECIMAL(12,2) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'POSTED',
  "idempotencyKey" TEXT NOT NULL,
  "origin" TEXT NOT NULL DEFAULT 'POSTED',
  "postedByUserId" TEXT NOT NULL,
  "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reversedAt" TIMESTAMP(3),
  "reversedByUserId" TEXT,
  "reversalReason" TEXT,
  CONSTRAINT "room_charge_postings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "room_charge_postings_status_valid" CHECK ("status" IN ('POSTED', 'REVERSED')),
  CONSTRAINT "room_charge_postings_origin_valid" CHECK ("origin" IN ('POSTED', 'CREATED_WITH_ORDER')),
  CONSTRAINT "room_charge_postings_amount_nonneg" CHECK ("amount" >= 0),
  CONSTRAINT "room_charge_postings_reversal_consistent" CHECK (("status" = 'POSTED' AND "reversedAt" IS NULL AND "reversedByUserId" IS NULL AND "reversalReason" IS NULL) OR ("status" = 'REVERSED' AND "reversedAt" IS NOT NULL AND "reversedByUserId" IS NOT NULL AND "reversalReason" IS NOT NULL))
);
-- A sale can be charged to ONE stay at a time; undoing it (REVERSED) frees it to be charged again, correctly.
CREATE UNIQUE INDEX "room_charge_postings_one_live_per_source" ON "room_charge_postings"("tenantId", "sourceType", "sourceId") WHERE "status" = 'POSTED';
CREATE UNIQUE INDEX "room_charge_postings_idempotency" ON "room_charge_postings"("tenantId", "idempotencyKey");
CREATE INDEX "room_charge_postings_reservationId_idx" ON "room_charge_postings"("tenantId", "reservationId", "status");
CREATE INDEX "room_charge_postings_unit_idx" ON "room_charge_postings"("tenantId", "propertyId", "businessUnitId", "postedAt");
ALTER TABLE "room_charge_postings" ADD CONSTRAINT "room_charge_postings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_charge_postings" ADD CONSTRAINT "room_charge_postings_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_charge_postings" ADD CONSTRAINT "room_charge_postings_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "room_charge_postings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "room_charge_postings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "room_charge_postings" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE ON "room_charge_postings" TO app_user;
REVOKE DELETE, TRUNCATE ON "room_charge_postings" FROM app_user;

-- The link's identity never changes; the only legal change is POSTED -> REVERSED (once, with who/when/why). A reversed
-- posting is final. No direct delete.
CREATE FUNCTION "room_charge_postings_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF pg_trigger_depth() <= 1 THEN
            RAISE EXCEPTION 'room-charge postings cannot be deleted directly' USING ERRCODE = '42501';
        END IF;
        RETURN OLD;
    END IF;
    IF NEW."tenantId" IS DISTINCT FROM OLD."tenantId" OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId" OR NEW."businessUnitId" IS DISTINCT FROM OLD."businessUnitId"
       OR NEW."sourceType" IS DISTINCT FROM OLD."sourceType" OR NEW."sourceId" IS DISTINCT FROM OLD."sourceId" OR NEW."reservationId" IS DISTINCT FROM OLD."reservationId"
       OR NEW."roomId" IS DISTINCT FROM OLD."roomId" OR NEW."amount" IS DISTINCT FROM OLD."amount" OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
       OR NEW."origin" IS DISTINCT FROM OLD."origin" OR NEW."postedByUserId" IS DISTINCT FROM OLD."postedByUserId" OR NEW."postedAt" IS DISTINCT FROM OLD."postedAt" THEN
        RAISE EXCEPTION 'a room-charge posting''s identity is immutable' USING ERRCODE = '42501';
    END IF;
    IF OLD."status" = 'REVERSED' THEN
        RAISE EXCEPTION 'a reversed room-charge posting is final' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER "room_charge_postings_guard"
    BEFORE UPDATE OR DELETE ON "room_charge_postings"
    FOR EACH ROW EXECUTE FUNCTION "room_charge_postings_guard"();
