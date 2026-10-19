-- P2 Package 1, Commit 1 (A1 backend foundation + A2 inventory) — 2026-10-19.
--
-- Purely additive: five new enum types, three new tables, nine new
-- nullable/defaulted columns on "rooms", guard triggers, and a data step that
-- writes configuration rows only (HOTEL_LODGE activation per existing
-- Accommodation installation, HOTEL_LODGE eligibility per existing room).
-- No existing row is modified or deleted; no existing constraint, policy or
-- grant is dropped or weakened.
--
-- Same discipline as WP-8B: the CREATE TYPE / ALTER TABLE / CREATE TABLE /
-- CREATE INDEX / ADD FOREIGN KEY statements are copied verbatim from
-- `npm run db:migrate:diff` (working tree vs the verified disposable shadow),
-- minus the known, unrelated FK/index-name drift that diff also emits.
-- Everything after the "security and integrity" marker is hand-written:
-- Prisma does not model partial indexes, CHECKs, RLS, grants or triggers.

-- CreateEnum
CREATE TYPE "AccommodationOperatingModel" AS ENUM ('HOTEL_LODGE', 'SHORT_STAY_RENTAL', 'SERVICED_APARTMENT', 'EXTENDED_STAY', 'RESIDENTIAL_RENTAL');

-- CreateEnum
CREATE TYPE "AccommodationModelStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "AccommodationUnitKind" AS ENUM ('ROOM', 'SUITE', 'STUDIO', 'APARTMENT', 'HOUSE', 'VILLA', 'CABIN', 'TENT', 'DORM_ROOM', 'BED');

-- CreateEnum
CREATE TYPE "UnitFurnishing" AS ENUM ('FURNISHED', 'SEMI_FURNISHED', 'UNFURNISHED');

-- CreateEnum
CREATE TYPE "BuildingStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- AlterTable
ALTER TABLE "rooms" ADD COLUMN     "accessInstructions" TEXT,
ADD COLUMN     "bathrooms" DECIMAL(3,1),
ADD COLUMN     "bedrooms" INTEGER,
ADD COLUMN     "buildingId" TEXT,
ADD COLUMN     "furnishing" "UnitFurnishing",
ADD COLUMN     "isSellable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "parentUnitId" TEXT,
ADD COLUMN     "sizeSqm" DECIMAL(8,2),
ADD COLUMN     "unitKind" "AccommodationUnitKind" NOT NULL DEFAULT 'ROOM';

-- CreateTable
CREATE TABLE "accommodation_model_activations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT,
    "model" "AccommodationOperatingModel" NOT NULL,
    "status" "AccommodationModelStatus" NOT NULL DEFAULT 'ACTIVE',
    "settings" JSONB,
    "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedByStaffId" TEXT,
    "disabledAt" TIMESTAMP(3),
    "disabledByStaffId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accommodation_model_activations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "buildings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "addressLine1" TEXT,
    "addressLine2" TEXT,
    "city" TEXT,
    "region" TEXT,
    "country" TEXT,
    "postalCode" TEXT,
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "accessInstructions" TEXT,
    "status" "BuildingStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deactivatedAt" TIMESTAMP(3),

    CONSTRAINT "buildings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "unit_model_eligibility" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "model" "AccommodationOperatingModel" NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "createdByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "unit_model_eligibility_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "accommodation_model_activations_tenantId_idx" ON "accommodation_model_activations"("tenantId");

-- CreateIndex
CREATE INDEX "accommodation_model_activations_propertyId_idx" ON "accommodation_model_activations"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "accommodation_model_activations_tenantId_propertyId_model_key" ON "accommodation_model_activations"("tenantId", "propertyId", "model");

-- CreateIndex
CREATE INDEX "buildings_tenantId_idx" ON "buildings"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "buildings_propertyId_code_key" ON "buildings"("propertyId", "code");

-- CreateIndex
CREATE INDEX "unit_model_eligibility_tenantId_idx" ON "unit_model_eligibility"("tenantId");

-- CreateIndex
CREATE INDEX "unit_model_eligibility_propertyId_idx" ON "unit_model_eligibility"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "unit_model_eligibility_roomId_model_effectiveFrom_key" ON "unit_model_eligibility"("roomId", "model", "effectiveFrom");

-- CreateIndex
CREATE INDEX "rooms_buildingId_idx" ON "rooms"("buildingId");

-- CreateIndex
CREATE INDEX "rooms_parentUnitId_idx" ON "rooms"("parentUnitId");

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "buildings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_parentUnitId_fkey" FOREIGN KEY ("parentUnitId") REFERENCES "rooms"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_model_activations" ADD CONSTRAINT "accommodation_model_activations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_model_activations" ADD CONSTRAINT "accommodation_model_activations_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_model_eligibility" ADD CONSTRAINT "unit_model_eligibility_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_model_eligibility" ADD CONSTRAINT "unit_model_eligibility_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "unit_model_eligibility" ADD CONSTRAINT "unit_model_eligibility_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ========================================================= security and integrity
--
-- 1. One tenant-wide default row per model. The compound unique above
--    cannot do it: Postgres treats NULL propertyIds as distinct (same
--    technique as business_unit_installations_tenant_wide_key).
CREATE UNIQUE INDEX "accommodation_model_activations_tenant_wide_key"
    ON "accommodation_model_activations" ("tenantId", "model") WHERE "propertyId" IS NULL;

-- 2. Value checks. Each one guards a field the service also validates, so
--    a bug in any writer is caught by the database instead of stored.
ALTER TABLE "accommodation_model_activations" ADD CONSTRAINT "accommodation_model_activations_disabled_shape_check"
    CHECK (("status" = 'DISABLED') = ("disabledAt" IS NOT NULL));
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_code_check" CHECK (length(btrim("code")) BETWEEN 1 AND 32);
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_name_check" CHECK (length(btrim("name")) >= 1);
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_country_check" CHECK ("country" IS NULL OR "country" ~ '^[A-Z]{2}$');
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_coordinates_check" CHECK (
    ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90)
    AND ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180)
    AND (("latitude" IS NULL) = ("longitude" IS NULL))
);
ALTER TABLE "buildings" ADD CONSTRAINT "buildings_inactive_shape_check"
    CHECK (("status" = 'INACTIVE') = ("deactivatedAt" IS NOT NULL));
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_unit_attributes_check" CHECK (
    ("bedrooms" IS NULL OR "bedrooms" >= 0)
    AND ("bathrooms" IS NULL OR "bathrooms" >= 0)
    AND ("sizeSqm" IS NULL OR "sizeSqm" > 0)
);
ALTER TABLE "unit_model_eligibility" ADD CONSTRAINT "unit_model_eligibility_range_check"
    CHECK ("effectiveTo" IS NULL OR "effectiveTo" > "effectiveFrom");

-- 3. Tenant isolation: identical pattern to every tenant-owned table since
--    20260713133931_reservation_ledger. FORCE so it binds the table owner
--    too (the migration role keeps BYPASSRLS for data steps like the one
--    below, as on every table).
ALTER TABLE "accommodation_model_activations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "accommodation_model_activations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "accommodation_model_activations"
    USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "accommodation_model_activations" TO app_user;

ALTER TABLE "buildings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "buildings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "buildings"
    USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "buildings" TO app_user;

ALTER TABLE "unit_model_eligibility" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "unit_model_eligibility" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "unit_model_eligibility"
    USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "unit_model_eligibility" TO app_user;

-- 4. Cross-row consistency guards. A foreign key only proves the referenced
--    row exists somewhere; it ignores RLS and never compares tenant or
--    property. These triggers prove the reference belongs to the SAME tenant
--    and SAME property (INV-01 for room types; same rule for buildings,
--    parents and eligibility). They run as the invoking role: under app_user
--    RLS already hides other tenants' rows (so a foreign id is simply "not
--    found"), and the explicit tenant comparison covers BYPASSRLS roles.
--    Error code 23514 (check_violation); messages are prefixed HC_INV_* so
--    the application can recognise them.

-- 4a. rooms: room type, building and composite parent must share the room's
--     tenant and property; composite depth is one level; a room never moves
--     between properties or tenants (nothing in the application does that,
--     and every child row keyed by (roomId, propertyId) relies on it).
CREATE FUNCTION "rooms_inventory_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
DECLARE
    v_property TEXT;
    v_tenant   TEXT;
    v_parent_of_parent TEXT;
BEGIN
    IF TG_OP = 'UPDATE' AND (NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
                             OR NEW."tenantId" IS DISTINCT FROM OLD."tenantId") THEN
        RAISE EXCEPTION 'HC_INV_ROOM_IMMUTABLE_OWNER: a room cannot move to another property or tenant'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'INSERT' OR NEW."roomTypeId" IS DISTINCT FROM OLD."roomTypeId" THEN
        SELECT rt."propertyId", rt."tenantId" INTO v_property, v_tenant
          FROM "room_types" rt WHERE rt."id" = NEW."roomTypeId";
        IF NOT FOUND OR v_property <> NEW."propertyId" OR v_tenant <> NEW."tenantId" THEN
            RAISE EXCEPTION 'HC_INV_ROOM_TYPE_PROPERTY: room type % does not belong to property %', NEW."roomTypeId", NEW."propertyId"
                USING ERRCODE = '23514';
        END IF;
    END IF;

    IF NEW."buildingId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."buildingId" IS DISTINCT FROM OLD."buildingId") THEN
        SELECT b."propertyId", b."tenantId" INTO v_property, v_tenant
          FROM "buildings" b WHERE b."id" = NEW."buildingId";
        IF NOT FOUND OR v_property <> NEW."propertyId" OR v_tenant <> NEW."tenantId" THEN
            RAISE EXCEPTION 'HC_INV_BUILDING_PROPERTY: building % does not belong to property %', NEW."buildingId", NEW."propertyId"
                USING ERRCODE = '23514';
        END IF;
    END IF;

    IF NEW."parentUnitId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."parentUnitId" IS DISTINCT FROM OLD."parentUnitId") THEN
        IF NEW."parentUnitId" = NEW."id" THEN
            RAISE EXCEPTION 'HC_INV_PARENT_CYCLE: a unit cannot be its own parent' USING ERRCODE = '23514';
        END IF;
        -- FOR SHARE: serialises against a concurrent transaction giving the
        -- parent a parent of its own (that UPDATE needs the row lock), so two
        -- concurrent edits cannot jointly build a two-level chain.
        SELECT p."propertyId", p."tenantId", p."parentUnitId" INTO v_property, v_tenant, v_parent_of_parent
          FROM "rooms" p WHERE p."id" = NEW."parentUnitId" FOR SHARE;
        IF NOT FOUND OR v_property <> NEW."propertyId" OR v_tenant <> NEW."tenantId" THEN
            RAISE EXCEPTION 'HC_INV_PARENT_PROPERTY: parent unit % does not belong to property %', NEW."parentUnitId", NEW."propertyId"
                USING ERRCODE = '23514';
        END IF;
        IF v_parent_of_parent IS NOT NULL THEN
            RAISE EXCEPTION 'HC_INV_PARENT_DEPTH: parent unit % is itself a component of another unit', NEW."parentUnitId"
                USING ERRCODE = '23514';
        END IF;
        IF TG_OP = 'UPDATE' AND EXISTS (SELECT 1 FROM "rooms" c WHERE c."parentUnitId" = NEW."id") THEN
            RAISE EXCEPTION 'HC_INV_PARENT_DEPTH: unit % has components and cannot itself become a component', NEW."id"
                USING ERRCODE = '23514';
        END IF;
    END IF;

    RETURN NEW;
END
$$;

CREATE TRIGGER "rooms_inventory_guard"
    BEFORE INSERT OR UPDATE OF "roomTypeId", "buildingId", "parentUnitId", "propertyId", "tenantId" ON "rooms"
    FOR EACH ROW EXECUTE FUNCTION "rooms_inventory_guard"();

-- 4b. room_types and buildings never move between properties/tenants: rooms
--     reference them under the same-property rule above, so moving the
--     referenced row would silently re-introduce INV-01.
CREATE FUNCTION "property_owned_row_immutable_owner"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."propertyId" IS DISTINCT FROM OLD."propertyId" OR NEW."tenantId" IS DISTINCT FROM OLD."tenantId" THEN
        RAISE EXCEPTION 'HC_INV_IMMUTABLE_OWNER: %.propertyId/tenantId cannot be changed', TG_TABLE_NAME
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER "room_types_immutable_owner"
    BEFORE UPDATE OF "propertyId", "tenantId" ON "room_types"
    FOR EACH ROW EXECUTE FUNCTION "property_owned_row_immutable_owner"();

CREATE TRIGGER "buildings_immutable_owner"
    BEFORE UPDATE OF "propertyId", "tenantId" ON "buildings"
    FOR EACH ROW EXECUTE FUNCTION "property_owned_row_immutable_owner"();

-- 4c. buildings and activation rows: the property must be the tenant's own.
CREATE FUNCTION "property_tenant_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."propertyId" IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM "properties" p WHERE p."id" = NEW."propertyId" AND p."tenantId" = NEW."tenantId"
    ) THEN
        RAISE EXCEPTION 'HC_INV_PROPERTY_TENANT: property % does not belong to tenant %', NEW."propertyId", NEW."tenantId"
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER "buildings_property_tenant_guard"
    BEFORE INSERT ON "buildings"
    FOR EACH ROW EXECUTE FUNCTION "property_tenant_guard"();

CREATE TRIGGER "accommodation_model_activations_property_tenant_guard"
    BEFORE INSERT OR UPDATE OF "propertyId", "tenantId" ON "accommodation_model_activations"
    FOR EACH ROW EXECUTE FUNCTION "property_tenant_guard"();

-- 4d. Unit-scoped rows (eligibility here; holds, blocks, stay segments and
--     the occupancy ledger in the next migration) must carry the unit's own
--     tenant and property. Shared by every unit-scoped table.
CREATE FUNCTION "unit_scope_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM "rooms" r
         WHERE r."id" = NEW."roomId" AND r."propertyId" = NEW."propertyId" AND r."tenantId" = NEW."tenantId"
    ) THEN
        RAISE EXCEPTION 'HC_INV_UNIT_SCOPE: unit % does not belong to property % of tenant %', NEW."roomId", NEW."propertyId", NEW."tenantId"
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER "unit_model_eligibility_scope_guard"
    BEFORE INSERT OR UPDATE OF "roomId", "propertyId", "tenantId" ON "unit_model_eligibility"
    FOR EACH ROW EXECUTE FUNCTION "unit_scope_guard"();

-- ========================================================= backward-compatible data step
--
-- Configuration rows only; nothing operational is touched. The application
-- also falls back to "no rows = HOTEL_LODGE" (accommodationModelService), so
-- behaviour is identical with or without these rows; they make the implicit
-- default explicit and auditable.

-- 5a. HOTEL_LODGE active for every existing Accommodation installation, in
--     the installation's own scope (tenant-wide install -> tenant-wide
--     default row; per-property install -> that property's row).
INSERT INTO "accommodation_model_activations" ("id", "tenantId", "propertyId", "model", "status", "activatedAt", "updatedAt")
SELECT gen_random_uuid()::text, i."tenantId", i."propertyId", 'HOTEL_LODGE', 'ACTIVE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM "business_unit_installations" i
 WHERE i."businessUnitId" = 'accommodation'
ON CONFLICT DO NOTHING;

-- 5b. HOTEL_LODGE eligibility for every existing room, effective from the
--     day the room was created.
INSERT INTO "unit_model_eligibility" ("id", "tenantId", "propertyId", "roomId", "model", "effectiveFrom", "createdAt")
SELECT gen_random_uuid()::text, r."tenantId", r."propertyId", r."id", 'HOTEL_LODGE', (r."createdAt" AT TIME ZONE 'UTC')::date, CURRENT_TIMESTAMP
  FROM "rooms" r
ON CONFLICT DO NOTHING;

-- 5c. Verify the data step before the migration commits; any mismatch aborts
--     the whole migration (nothing is applied).
DO $$
DECLARE
    v_installs INTEGER;
    v_install_scopes INTEGER;
    v_activation_rows INTEGER;
    v_rooms INTEGER;
    v_eligibility_rows INTEGER;
BEGIN
    SELECT count(*), count(DISTINCT ("tenantId", COALESCE("propertyId", '')))
      INTO v_installs, v_install_scopes
      FROM "business_unit_installations" WHERE "businessUnitId" = 'accommodation';
    SELECT count(*) INTO v_activation_rows FROM "accommodation_model_activations";
    SELECT count(*) INTO v_rooms FROM "rooms";
    SELECT count(*) INTO v_eligibility_rows FROM "unit_model_eligibility";
    IF v_activation_rows <> v_install_scopes THEN
        RAISE EXCEPTION 'P2 backfill check failed: % accommodation installation scopes but % activation rows', v_install_scopes, v_activation_rows;
    END IF;
    IF v_eligibility_rows <> v_rooms THEN
        RAISE EXCEPTION 'P2 backfill check failed: % rooms but % eligibility rows', v_rooms, v_eligibility_rows;
    END IF;
    RAISE NOTICE 'P2 commit-1 backfill: % accommodation installations (% scopes) -> % HOTEL_LODGE activation rows; % rooms -> % HOTEL_LODGE eligibility rows',
        v_installs, v_install_scopes, v_activation_rows, v_rooms, v_eligibility_rows;
END
$$;
