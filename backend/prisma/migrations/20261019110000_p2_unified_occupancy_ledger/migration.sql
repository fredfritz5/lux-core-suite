-- P2 Package 1, Commit 2 (A3a unified occupancy foundation) — 2026-10-19.
--
-- Additive. Four new tables (stay segments, holds, blocks, the occupancy
-- ledger), seven new enum types, one new CHECK on "reservations" (INV-03),
-- triggers that maintain the ledger, and a backfill that writes one stay
-- segment (and its ledger row) per existing reservation. No existing row is
-- modified or deleted. The existing no_overlapping_reservations exclusion
-- constraint is NOT touched: it stays as an independent second guard until
-- A4 replaces it (Doc B §3.6.4).
--
-- The CREATE TYPE / CREATE TABLE / CREATE INDEX / ADD FOREIGN KEY statements
-- are copied verbatim from `npm run db:migrate:diff` (working tree vs the
-- verified disposable shadow), minus the known unrelated drift. Everything
-- after the "occupancy integrity" marker is hand-written.

-- CreateEnum
CREATE TYPE "OccupancyKind" AS ENUM ('RESERVATION_STAY', 'TENANCY', 'HOLD', 'MAINTENANCE_BLOCK', 'OWNER_BLOCK');

-- CreateEnum
CREATE TYPE "OccupancySourceType" AS ENUM ('RESERVATION_STAY_SEGMENT', 'INVENTORY_HOLD', 'INVENTORY_BLOCK', 'RESIDENTIAL_TENANCY');

-- CreateEnum
CREATE TYPE "StaySegmentReason" AS ENUM ('BOOKED', 'MOVED', 'EXTENDED', 'SHORTENED');

-- CreateEnum
CREATE TYPE "InventoryHoldSource" AS ENUM ('DIRECT', 'WALK_IN', 'EXTERNAL_CHANNEL', 'STAFF_QUOTE');

-- CreateEnum
CREATE TYPE "InventoryHoldStatus" AS ENUM ('ACTIVE', 'CONVERTED', 'RELEASED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "InventoryBlockKind" AS ENUM ('MAINTENANCE', 'OUT_OF_ORDER', 'OWNER_USE', 'SEASONAL_CLOSURE');

-- CreateEnum
CREATE TYPE "InventoryBlockStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "reservation_stay_segments" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "sequence" INTEGER NOT NULL DEFAULT 1,
    "reason" "StaySegmentReason" NOT NULL DEFAULT 'BOOKED',
    "createdByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservation_stay_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_holds" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "source" "InventoryHoldSource" NOT NULL,
    "operatingModel" "AccommodationOperatingModel",
    "status" "InventoryHoldStatus" NOT NULL DEFAULT 'ACTIVE',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "convertedReservationId" TEXT,
    "createdByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "inventory_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_blocks" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "kind" "InventoryBlockKind" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "reason" TEXT NOT NULL,
    "maintenanceTaskId" TEXT,
    "status" "InventoryBlockStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "inventory_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_occupancy" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "kind" "OccupancyKind" NOT NULL,
    "operatingModel" "AccommodationOperatingModel",
    "sourceType" "OccupancySourceType" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "componentOf" TEXT,
    "blocking" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "unit_occupancy_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reservation_stay_segments_tenantId_idx" ON "reservation_stay_segments"("tenantId");

-- CreateIndex
CREATE INDEX "reservation_stay_segments_roomId_idx" ON "reservation_stay_segments"("roomId");

-- CreateIndex
CREATE UNIQUE INDEX "reservation_stay_segments_reservationId_sequence_key" ON "reservation_stay_segments"("reservationId", "sequence");

-- CreateIndex
CREATE INDEX "inventory_holds_tenantId_idx" ON "inventory_holds"("tenantId");

-- CreateIndex
CREATE INDEX "inventory_holds_roomId_status_idx" ON "inventory_holds"("roomId", "status");

-- CreateIndex
CREATE INDEX "inventory_holds_status_expiresAt_idx" ON "inventory_holds"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "inventory_blocks_tenantId_idx" ON "inventory_blocks"("tenantId");

-- CreateIndex
CREATE INDEX "inventory_blocks_roomId_status_idx" ON "inventory_blocks"("roomId", "status");

-- CreateIndex
CREATE INDEX "unit_occupancy_tenantId_idx" ON "unit_occupancy"("tenantId");

-- CreateIndex
CREATE INDEX "unit_occupancy_roomId_startDate_idx" ON "unit_occupancy"("roomId", "startDate");

-- CreateIndex
CREATE INDEX "unit_occupancy_propertyId_startDate_idx" ON "unit_occupancy"("propertyId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "unit_occupancy_sourceType_sourceId_roomId_key" ON "unit_occupancy"("sourceType", "sourceId", "roomId");

-- AddForeignKey
ALTER TABLE "reservation_stay_segments" ADD CONSTRAINT "reservation_stay_segments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_stay_segments" ADD CONSTRAINT "reservation_stay_segments_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_stay_segments" ADD CONSTRAINT "reservation_stay_segments_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservation_stay_segments" ADD CONSTRAINT "reservation_stay_segments_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_holds" ADD CONSTRAINT "inventory_holds_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_holds" ADD CONSTRAINT "inventory_holds_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_holds" ADD CONSTRAINT "inventory_holds_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_blocks" ADD CONSTRAINT "inventory_blocks_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_blocks" ADD CONSTRAINT "inventory_blocks_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_blocks" ADD CONSTRAINT "inventory_blocks_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_blocks" ADD CONSTRAINT "inventory_blocks_maintenanceTaskId_fkey" FOREIGN KEY ("maintenanceTaskId") REFERENCES "maintenance_tasks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_occupancy" ADD CONSTRAINT "unit_occupancy_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_occupancy" ADD CONSTRAINT "unit_occupancy_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_occupancy" ADD CONSTRAINT "unit_occupancy_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ========================================================= occupancy integrity
--
-- 1. Date-range shape. Every period is [startDate, endDate): the end date is
--    the departure/release day and is not occupied, so same-day turnover is
--    never a conflict (identical to no_overlapping_reservations' "[)").
ALTER TABLE "reservation_stay_segments" ADD CONSTRAINT "reservation_stay_segments_range_check" CHECK ("endDate" > "startDate");
ALTER TABLE "reservation_stay_segments" ADD CONSTRAINT "reservation_stay_segments_sequence_check" CHECK ("sequence" >= 1);
ALTER TABLE "inventory_holds" ADD CONSTRAINT "inventory_holds_range_check" CHECK ("endDate" > "startDate");
ALTER TABLE "inventory_holds" ADD CONSTRAINT "inventory_holds_expiry_check" CHECK ("expiresAt" > "createdAt");
ALTER TABLE "inventory_blocks" ADD CONSTRAINT "inventory_blocks_range_check" CHECK ("endDate" IS NULL OR "endDate" > "startDate");
ALTER TABLE "inventory_blocks" ADD CONSTRAINT "inventory_blocks_reason_check" CHECK (length(btrim("reason")) >= 1);
ALTER TABLE "unit_occupancy" ADD CONSTRAINT "unit_occupancy_range_check" CHECK ("endDate" IS NULL OR "endDate" > "startDate");
ALTER TABLE "unit_occupancy" ADD CONSTRAINT "unit_occupancy_kind_source_check" CHECK (
    ("kind" = 'RESERVATION_STAY' AND "sourceType" = 'RESERVATION_STAY_SEGMENT')
    OR ("kind" = 'HOLD' AND "sourceType" = 'INVENTORY_HOLD')
    OR ("kind" IN ('MAINTENANCE_BLOCK', 'OWNER_BLOCK') AND "sourceType" = 'INVENTORY_BLOCK')
    OR ("kind" = 'TENANCY' AND "sourceType" = 'RESIDENTIAL_TENANCY')
);

-- 2. THE guarantee: a unit-night can be held by at most one blocking
--    commitment, whatever produced it. btree_gist was installed by
--    20260713133931_reservation_ledger. NULL endDate = unbounded upper end.
--    The predicate deliberately contains no now(): hold expiry is handled by
--    releasing expired holds inside the claiming transaction (§5 below), not
--    by pretending an expired-but-still-blocking row is invisible.
ALTER TABLE "unit_occupancy" ADD CONSTRAINT "unit_occupancy_no_overlap"
    EXCLUDE USING gist (
        "roomId" WITH =,
        daterange("startDate", "endDate", '[)') WITH &&
    )
    WHERE ("blocking");

-- 3. INV-03 at the data layer: a reservation covers at least one night. A
--    zero-night row would be an EMPTY daterange, which overlaps nothing and
--    therefore slipped past no_overlapping_reservations. Existing rows are
--    checked first; any legacy violation is reported (NOTICE) and kept, the
--    constraint is then added NOT VALID (still enforced for every new or
--    changed row) instead of rewriting history. With zero violations it is
--    added fully validated.
DO $$
DECLARE
    v_bad INTEGER;
BEGIN
    SELECT count(*) INTO v_bad FROM "reservations" WHERE "checkOut" <= "checkIn";
    IF v_bad = 0 THEN
        ALTER TABLE "reservations" ADD CONSTRAINT "reservations_stay_dates_valid" CHECK ("checkOut" > "checkIn");
        RAISE NOTICE 'INV-03: no legacy reservation violates checkOut > checkIn; constraint added and validated';
    ELSE
        ALTER TABLE "reservations" ADD CONSTRAINT "reservations_stay_dates_valid" CHECK ("checkOut" > "checkIn") NOT VALID;
        RAISE NOTICE 'INV-03: % legacy reservation(s) have checkOut <= checkIn; constraint added NOT VALID (enforced for new/changed rows), legacy rows reported, not altered', v_bad;
    END IF;
END
$$;

-- 4. Tenant isolation (same pattern as every tenant-owned table).
ALTER TABLE "reservation_stay_segments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reservation_stay_segments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "reservation_stay_segments"
    USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "reservation_stay_segments" TO app_user;

ALTER TABLE "inventory_holds" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_holds" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "inventory_holds"
    USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "inventory_holds" TO app_user;

ALTER TABLE "inventory_blocks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "inventory_blocks" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "inventory_blocks"
    USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "inventory_blocks" TO app_user;

-- The ledger is written by the triggers below, which run as the invoking
-- role (app_user under RLS), so app_user needs write privileges on it; the
-- application itself never writes it directly.
ALTER TABLE "unit_occupancy" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "unit_occupancy" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "unit_occupancy"
    USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "unit_occupancy" TO app_user;

-- 5. Scope guards: every unit-scoped row carries its unit's own tenant and
--    property (unit_scope_guard from the previous migration); a segment
--    carries its reservation's; a block's maintenance task is the unit's.
CREATE TRIGGER "reservation_stay_segments_scope_guard"
    BEFORE INSERT OR UPDATE OF "roomId", "propertyId", "tenantId" ON "reservation_stay_segments"
    FOR EACH ROW EXECUTE FUNCTION "unit_scope_guard"();
CREATE TRIGGER "inventory_holds_scope_guard"
    BEFORE INSERT OR UPDATE OF "roomId", "propertyId", "tenantId" ON "inventory_holds"
    FOR EACH ROW EXECUTE FUNCTION "unit_scope_guard"();
CREATE TRIGGER "inventory_blocks_scope_guard"
    BEFORE INSERT OR UPDATE OF "roomId", "propertyId", "tenantId" ON "inventory_blocks"
    FOR EACH ROW EXECUTE FUNCTION "unit_scope_guard"();
CREATE TRIGGER "unit_occupancy_scope_guard"
    BEFORE INSERT OR UPDATE OF "roomId", "propertyId", "tenantId" ON "unit_occupancy"
    FOR EACH ROW EXECUTE FUNCTION "unit_scope_guard"();

CREATE FUNCTION "reservation_stay_segments_reservation_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "reservations" r
         WHERE r."id" = NEW."reservationId" AND r."tenantId" = NEW."tenantId" AND r."propertyId" = NEW."propertyId"
    ) THEN
        RAISE EXCEPTION 'HC_INV_SEGMENT_SCOPE: segment must share its reservation''s tenant and property'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER "reservation_stay_segments_reservation_guard"
    BEFORE INSERT OR UPDATE OF "reservationId", "propertyId", "tenantId" ON "reservation_stay_segments"
    FOR EACH ROW EXECUTE FUNCTION "reservation_stay_segments_reservation_guard"();

CREATE FUNCTION "inventory_blocks_task_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."maintenanceTaskId" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "maintenance_tasks" t
         WHERE t."id" = NEW."maintenanceTaskId" AND t."tenantId" = NEW."tenantId" AND t."propertyId" = NEW."propertyId"
           AND (t."roomId" IS NULL OR t."roomId" = NEW."roomId")
    ) THEN
        RAISE EXCEPTION 'HC_INV_BLOCK_TASK_SCOPE: maintenance task must belong to the same property and unit'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER "inventory_blocks_task_guard"
    BEFORE INSERT OR UPDATE OF "maintenanceTaskId", "roomId", "propertyId", "tenantId" ON "inventory_blocks"
    FOR EACH ROW EXECUTE FUNCTION "inventory_blocks_task_guard"();

-- 6. The ledger writer. Applies one commitment to the ledger: the unit it
--    was made on plus — if that unit is a composite parent — every component
--    unit (componentOf = the parent). Whole-vs-part conflicts are therefore
--    ordinary overlaps on the component rows; two components booked
--    independently never share a row and never conflict. Child commitments
--    write only the child row: the parent cannot then be sold whole because
--    the whole-parent commitment would need that same child row.
--
--    Before claiming blocking rows it releases any EXPIRED hold that still
--    blocks one of the target units, inside this same transaction — so an
--    expired hold can never block a valid booking even if the sweeper has
--    not run (the constraint itself cannot use now()). Rows are written in
--    ascending roomId order. A conflicting blocking row raises 23P01 here and
--    aborts the owning write.
--
--    SECURITY INVOKER (default): runs under the caller's RLS context.
CREATE FUNCTION "hc_occupancy_apply"(
    p_source_type "OccupancySourceType",
    p_source_id   TEXT,
    p_tenant      TEXT,
    p_property    TEXT,
    p_room        TEXT,
    p_start       DATE,
    p_end         DATE,
    p_kind        "OccupancyKind",
    p_model       "AccommodationOperatingModel",
    p_blocking    BOOLEAN
) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    v_targets TEXT[];
    v_room    TEXT;
BEGIN
    SELECT array_agg(t."id" ORDER BY t."id") INTO v_targets
      FROM (SELECT p_room AS "id" UNION SELECT r."id" FROM "rooms" r WHERE r."parentUnitId" = p_room) t;

    IF p_blocking THEN
        UPDATE "inventory_holds" h
           SET "status" = 'EXPIRED', "releasedAt" = COALESCE(h."releasedAt", now()), "updatedAt" = now()
         WHERE h."status" = 'ACTIVE'
           AND h."expiresAt" <= now()
           AND NOT (p_source_type = 'INVENTORY_HOLD' AND h."id" = p_source_id)
           AND h."id" IN (
               SELECT o."sourceId" FROM "unit_occupancy" o
                WHERE o."sourceType" = 'INVENTORY_HOLD' AND o."blocking" AND o."roomId" = ANY (v_targets)
           );
    END IF;

    DELETE FROM "unit_occupancy" o
     WHERE o."sourceType" = p_source_type AND o."sourceId" = p_source_id AND NOT (o."roomId" = ANY (v_targets));

    FOREACH v_room IN ARRAY v_targets LOOP
        INSERT INTO "unit_occupancy" AS o
            ("tenantId", "propertyId", "roomId", "startDate", "endDate", "kind", "operatingModel",
             "sourceType", "sourceId", "componentOf", "blocking", "releasedAt", "createdAt", "updatedAt")
        VALUES
            (p_tenant, p_property, v_room, p_start, p_end, p_kind, p_model,
             p_source_type, p_source_id, CASE WHEN v_room = p_room THEN NULL ELSE p_room END, p_blocking,
             CASE WHEN p_blocking THEN NULL ELSE now() END, now(), now())
        ON CONFLICT ("sourceType", "sourceId", "roomId") DO UPDATE
           SET "startDate" = EXCLUDED."startDate",
               "endDate" = EXCLUDED."endDate",
               "kind" = EXCLUDED."kind",
               "operatingModel" = EXCLUDED."operatingModel",
               "componentOf" = EXCLUDED."componentOf",
               "blocking" = EXCLUDED."blocking",
               "releasedAt" = CASE WHEN EXCLUDED."blocking" THEN NULL ELSE COALESCE(o."releasedAt", now()) END,
               "updatedAt" = now()
         WHERE (o."startDate", o."endDate", o."kind", o."operatingModel", o."componentOf", o."blocking")
               IS DISTINCT FROM
               (EXCLUDED."startDate", EXCLUDED."endDate", EXCLUDED."kind", EXCLUDED."operatingModel", EXCLUDED."componentOf", EXCLUDED."blocking");
    END LOOP;
END
$$;

-- 6a. Owner-table adapters: read the owning row and apply it.
--     Blocking statuses (Doc B §3.6.3): a stay of a CONFIRMED / CHECKING_IN /
--     CHECKED_IN reservation (the same set no_overlapping_reservations uses);
--     an ACTIVE, unexpired hold; an ACTIVE block.
CREATE FUNCTION "hc_occupancy_sync_segment"(p_segment_id TEXT) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    s RECORD;
BEGIN
    SELECT seg."id", seg."tenantId", seg."propertyId", seg."roomId", seg."startDate", seg."endDate", r."status" AS "reservationStatus"
      INTO s
      FROM "reservation_stay_segments" seg
      JOIN "reservations" r ON r."id" = seg."reservationId"
     WHERE seg."id" = p_segment_id;
    IF NOT FOUND THEN
        DELETE FROM "unit_occupancy" WHERE "sourceType" = 'RESERVATION_STAY_SEGMENT' AND "sourceId" = p_segment_id;
        RETURN;
    END IF;
    PERFORM "hc_occupancy_apply"('RESERVATION_STAY_SEGMENT', s."id", s."tenantId", s."propertyId", s."roomId",
        s."startDate", s."endDate", 'RESERVATION_STAY', NULL,
        s."reservationStatus" IN ('CONFIRMED', 'CHECKING_IN', 'CHECKED_IN'));
END
$$;

CREATE FUNCTION "hc_occupancy_sync_hold"(p_hold_id TEXT) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    h RECORD;
BEGIN
    SELECT * INTO h FROM "inventory_holds" WHERE "id" = p_hold_id;
    IF NOT FOUND THEN
        DELETE FROM "unit_occupancy" WHERE "sourceType" = 'INVENTORY_HOLD' AND "sourceId" = p_hold_id;
        RETURN;
    END IF;
    PERFORM "hc_occupancy_apply"('INVENTORY_HOLD', h."id", h."tenantId", h."propertyId", h."roomId",
        h."startDate", h."endDate", 'HOLD', h."operatingModel",
        h."status" = 'ACTIVE' AND h."expiresAt" > now());
END
$$;

CREATE FUNCTION "hc_occupancy_sync_block"(p_block_id TEXT) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    b RECORD;
BEGIN
    SELECT * INTO b FROM "inventory_blocks" WHERE "id" = p_block_id;
    IF NOT FOUND THEN
        DELETE FROM "unit_occupancy" WHERE "sourceType" = 'INVENTORY_BLOCK' AND "sourceId" = p_block_id;
        RETURN;
    END IF;
    PERFORM "hc_occupancy_apply"('INVENTORY_BLOCK', b."id", b."tenantId", b."propertyId", b."roomId",
        b."startDate", b."endDate",
        (CASE WHEN b."kind" = 'OWNER_USE' THEN 'OWNER_BLOCK' ELSE 'MAINTENANCE_BLOCK' END)::"OccupancyKind",
        NULL, b."status" = 'ACTIVE');
END
$$;

-- 6b. Re-applies a commitment from its own direct ledger row. Used when a
--     unit joins or leaves a composite parent, so the parent's existing
--     commitments are expanded to (or withdrawn from) the component. Works
--     for every source type, including RESIDENTIAL_TENANCY rows that have no
--     owning table until A5.
CREATE FUNCTION "hc_occupancy_reapply"(p_source_type "OccupancySourceType", p_source_id TEXT) RETURNS void
    LANGUAGE plpgsql AS $$
DECLARE
    d RECORD;
BEGIN
    SELECT * INTO d FROM "unit_occupancy"
     WHERE "sourceType" = p_source_type AND "sourceId" = p_source_id AND "componentOf" IS NULL;
    IF NOT FOUND THEN
        RETURN;
    END IF;
    PERFORM "hc_occupancy_apply"(d."sourceType", d."sourceId", d."tenantId", d."propertyId", d."roomId",
        d."startDate", d."endDate", d."kind", d."operatingModel", d."blocking");
END
$$;

-- 7. Triggers on the owning tables. They run inside the owning write's
--    transaction: if the ledger refuses (23P01), the reservation / hold /
--    block write is rolled back with it.
CREATE FUNCTION "reservation_stay_segments_occupancy"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM "unit_occupancy" WHERE "sourceType" = 'RESERVATION_STAY_SEGMENT' AND "sourceId" = OLD."id";
        RETURN OLD;
    END IF;
    PERFORM "hc_occupancy_sync_segment"(NEW."id");
    RETURN NEW;
END
$$;
CREATE TRIGGER "reservation_stay_segments_occupancy"
    AFTER INSERT OR UPDATE OR DELETE ON "reservation_stay_segments"
    FOR EACH ROW EXECUTE FUNCTION "reservation_stay_segments_occupancy"();

CREATE FUNCTION "inventory_holds_occupancy"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM "unit_occupancy" WHERE "sourceType" = 'INVENTORY_HOLD' AND "sourceId" = OLD."id";
        RETURN OLD;
    END IF;
    PERFORM "hc_occupancy_sync_hold"(NEW."id");
    RETURN NEW;
END
$$;
CREATE TRIGGER "inventory_holds_occupancy"
    AFTER INSERT OR UPDATE OR DELETE ON "inventory_holds"
    FOR EACH ROW EXECUTE FUNCTION "inventory_holds_occupancy"();

CREATE FUNCTION "inventory_blocks_occupancy"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM "unit_occupancy" WHERE "sourceType" = 'INVENTORY_BLOCK' AND "sourceId" = OLD."id";
        RETURN OLD;
    END IF;
    PERFORM "hc_occupancy_sync_block"(NEW."id");
    RETURN NEW;
END
$$;
CREATE TRIGGER "inventory_blocks_occupancy"
    AFTER INSERT OR UPDATE OR DELETE ON "inventory_blocks"
    FOR EACH ROW EXECUTE FUNCTION "inventory_blocks_occupancy"();

-- 7a. Reservations -> their single stay segment (A3a). Every reservation
--     writer (staff, public, OTA, imports, fixtures) is covered without
--     having to remember to call a service. A status change re-syncs the
--     ledger row's blocking flag (cancel/no-show/checkout release; restore
--     re-blocks and is re-checked by the exclusion constraint). A4 replaces
--     this with segment-first writes for moves and amendments.
CREATE FUNCTION "reservations_sync_stay_segment"() RETURNS trigger
    LANGUAGE plpgsql AS $$
DECLARE
    v_segment_id TEXT;
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO "reservation_stay_segments"
            ("tenantId", "propertyId", "reservationId", "roomId", "startDate", "endDate", "sequence", "reason", "createdAt", "updatedAt")
        VALUES (NEW."tenantId", NEW."propertyId", NEW."id", NEW."roomId", NEW."checkIn", NEW."checkOut", 1, 'BOOKED', now(), now());
        RETURN NEW;
    END IF;

    SELECT "id" INTO v_segment_id FROM "reservation_stay_segments" WHERE "reservationId" = NEW."id" AND "sequence" = 1;
    IF v_segment_id IS NULL THEN
        -- Only a legacy row that could not be backfilled (invalid dates) has
        -- no segment; give it one once its dates are valid.
        IF NEW."checkOut" > NEW."checkIn" THEN
            INSERT INTO "reservation_stay_segments"
                ("tenantId", "propertyId", "reservationId", "roomId", "startDate", "endDate", "sequence", "reason", "createdAt", "updatedAt")
            VALUES (NEW."tenantId", NEW."propertyId", NEW."id", NEW."roomId", NEW."checkIn", NEW."checkOut", 1, 'BOOKED', now(), now());
        END IF;
        RETURN NEW;
    END IF;

    IF NEW."roomId" IS DISTINCT FROM OLD."roomId" OR NEW."checkIn" IS DISTINCT FROM OLD."checkIn" OR NEW."checkOut" IS DISTINCT FROM OLD."checkOut" THEN
        UPDATE "reservation_stay_segments"
           SET "roomId" = NEW."roomId", "startDate" = NEW."checkIn", "endDate" = NEW."checkOut", "updatedAt" = now()
         WHERE "id" = v_segment_id;           -- its own trigger re-syncs the ledger
    ELSIF NEW."status" IS DISTINCT FROM OLD."status" THEN
        PERFORM "hc_occupancy_sync_segment"(v_segment_id);
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER "reservations_sync_stay_segment"
    AFTER INSERT OR UPDATE OF "roomId", "checkIn", "checkOut", "status" ON "reservations"
    FOR EACH ROW EXECUTE FUNCTION "reservations_sync_stay_segment"();

-- 7b. Composite membership changes: when a unit joins or leaves a parent,
--     re-apply the affected parents' commitments so their component rows
--     appear on (or disappear from) the unit. Joining a parent that is
--     already committed on dates the unit is committed on fails with 23P01.
CREATE FUNCTION "rooms_composite_occupancy"() RETURNS trigger
    LANGUAGE plpgsql AS $$
DECLARE
    src RECORD;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW."parentUnitId" IS NOT DISTINCT FROM OLD."parentUnitId" THEN
        RETURN NEW;
    END IF;
    FOR src IN
        SELECT DISTINCT o."sourceType", o."sourceId"
          FROM "unit_occupancy" o
         WHERE o."componentOf" IS NULL
           AND o."roomId" IN (NEW."parentUnitId", CASE WHEN TG_OP = 'UPDATE' THEN OLD."parentUnitId" END)
         ORDER BY o."sourceType", o."sourceId"
    LOOP
        PERFORM "hc_occupancy_reapply"(src."sourceType", src."sourceId");
    END LOOP;
    RETURN NEW;
END
$$;
CREATE TRIGGER "rooms_composite_occupancy"
    AFTER INSERT OR UPDATE OF "parentUnitId" ON "rooms"
    FOR EACH ROW EXECUTE FUNCTION "rooms_composite_occupancy"();

-- 8. Consistency report: every reservation in a blocking status has a
--    blocking ledger row for its stay, and every blocking ledger row's owner
--    is itself blocking. Runs under the caller's RLS (one tenant at a time).
--    Used by the backfill check below, by the test suite, and is intended
--    for a nightly check while the two guards run in parallel (until A4).
CREATE FUNCTION "hc_occupancy_consistency_report"()
    RETURNS TABLE ("problem" TEXT, "reservationId" TEXT, "roomId" TEXT)
    LANGUAGE sql STABLE AS $$
    SELECT 'blocking reservation without a blocking ledger row', r."id", r."roomId"
      FROM "reservations" r
     WHERE r."status" IN ('CONFIRMED', 'CHECKING_IN', 'CHECKED_IN')
       AND r."checkOut" > r."checkIn"
       AND NOT EXISTS (
           SELECT 1 FROM "reservation_stay_segments" s
             JOIN "unit_occupancy" o ON o."sourceType" = 'RESERVATION_STAY_SEGMENT' AND o."sourceId" = s."id"
                                    AND o."roomId" = r."roomId" AND o."blocking"
            WHERE s."reservationId" = r."id"
              AND o."startDate" = r."checkIn" AND o."endDate" = r."checkOut")
    UNION ALL
    SELECT 'blocking ledger row for a non-blocking reservation', s."reservationId", o."roomId"
      FROM "unit_occupancy" o
      JOIN "reservation_stay_segments" s ON o."sourceType" = 'RESERVATION_STAY_SEGMENT' AND o."sourceId" = s."id"
      JOIN "reservations" r ON r."id" = s."reservationId"
     WHERE o."blocking" AND r."status" NOT IN ('CONFIRMED', 'CHECKING_IN', 'CHECKED_IN')
    UNION ALL
    SELECT 'blocking ledger row for an inactive hold or block', o."sourceId", o."roomId"
      FROM "unit_occupancy" o
     WHERE o."blocking"
       AND ((o."sourceType" = 'INVENTORY_HOLD' AND NOT EXISTS (SELECT 1 FROM "inventory_holds" h WHERE h."id" = o."sourceId" AND h."status" = 'ACTIVE'))
         OR (o."sourceType" = 'INVENTORY_BLOCK' AND NOT EXISTS (SELECT 1 FROM "inventory_blocks" b WHERE b."id" = o."sourceId" AND b."status" = 'ACTIVE')));
$$;

-- ========================================================= backfill
--
-- 9. One stay segment per existing reservation with a valid date range (its
--    trigger writes the ledger row: blocking for CONFIRMED / CHECKING_IN /
--    CHECKED_IN, non-blocking history otherwise). No reservation column is
--    read for anything but copying; no reservation row is written.
--    Existing blocking reservations cannot conflict with each other in the
--    ledger: no_overlapping_reservations already guarantees they do not
--    overlap, and no hold, block or composite parent exists yet. A conflict
--    would raise 23P01 and abort the whole migration (nothing applied).
INSERT INTO "reservation_stay_segments"
    ("tenantId", "propertyId", "reservationId", "roomId", "startDate", "endDate", "sequence", "reason", "createdAt", "updatedAt")
SELECT r."tenantId", r."propertyId", r."id", r."roomId", r."checkIn", r."checkOut", 1, 'BOOKED', r."createdAt", now()
  FROM "reservations" r
 WHERE r."checkOut" > r."checkIn"
 ORDER BY r."roomId", r."checkIn";

-- 10. Verify the backfill before the migration commits.
DO $$
DECLARE
    v_reservations   INTEGER;
    v_valid          INTEGER;
    v_invalid        INTEGER;
    v_blocking       INTEGER;
    v_segments       INTEGER;
    v_ledger         INTEGER;
    v_ledger_block   INTEGER;
    v_problems       INTEGER;
BEGIN
    SELECT count(*), count(*) FILTER (WHERE "checkOut" > "checkIn"), count(*) FILTER (WHERE "checkOut" <= "checkIn"),
           count(*) FILTER (WHERE "checkOut" > "checkIn" AND "status" IN ('CONFIRMED', 'CHECKING_IN', 'CHECKED_IN'))
      INTO v_reservations, v_valid, v_invalid, v_blocking
      FROM "reservations";
    SELECT count(*) INTO v_segments FROM "reservation_stay_segments";
    SELECT count(*), count(*) FILTER (WHERE "blocking") INTO v_ledger, v_ledger_block
      FROM "unit_occupancy" WHERE "sourceType" = 'RESERVATION_STAY_SEGMENT';
    SELECT count(*) INTO v_problems FROM "hc_occupancy_consistency_report"();

    IF v_segments <> v_valid THEN
        RAISE EXCEPTION 'P2 backfill check failed: % valid reservations but % stay segments', v_valid, v_segments;
    END IF;
    IF v_ledger <> v_valid THEN
        RAISE EXCEPTION 'P2 backfill check failed: % valid reservations but % ledger rows', v_valid, v_ledger;
    END IF;
    IF v_ledger_block <> v_blocking THEN
        RAISE EXCEPTION 'P2 backfill check failed: % blocking reservations but % blocking ledger rows', v_blocking, v_ledger_block;
    END IF;
    IF v_problems <> 0 THEN
        RAISE EXCEPTION 'P2 backfill check failed: consistency report lists % problem(s)', v_problems;
    END IF;
    RAISE NOTICE 'P2 commit-2 backfill: % reservations (% valid, % legacy invalid) -> % segments, % ledger rows (% blocking)',
        v_reservations, v_valid, v_invalid, v_segments, v_ledger, v_ledger_block;
END
$$;
