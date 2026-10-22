-- CreateEnum
CREATE TYPE "AccommodationRateBasis" AS ENUM ('NIGHTLY', 'WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "AccommodationRatePlanStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AccommodationRateLineKind" AS ENUM ('ROOM', 'FEE', 'DISCOUNT', 'TAX');

-- AlterTable
ALTER TABLE "reservations" ADD COLUMN     "operatingModel" "AccommodationOperatingModel",
ADD COLUMN     "ratePlanId" TEXT;

-- CreateTable
CREATE TABLE "accommodation_rate_plans" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomTypeId" TEXT,
    "roomId" TEXT,
    "model" "AccommodationOperatingModel" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "basis" "AccommodationRateBasis" NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "status" "AccommodationRatePlanStatus" NOT NULL DEFAULT 'DRAFT',
    "validFrom" DATE,
    "validTo" DATE,
    "minStayNights" INTEGER,
    "maxStayNights" INTEGER,
    "weeklyRemainderNightlyAmount" DECIMAL(12,2),
    "cancellationTerms" JSONB,
    "createdByStaffId" TEXT,
    "updatedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accommodation_rate_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accommodation_rate_prices" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "ratePlanId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "daysOfWeek" INTEGER NOT NULL DEFAULT 127,
    "amount" DECIMAL(12,2) NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accommodation_rate_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accommodation_quotes" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "operatingModel" "AccommodationOperatingModel" NOT NULL,
    "ratePlanId" TEXT NOT NULL,
    "checkIn" DATE NOT NULL,
    "checkOut" DATE NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "accommodationTotal" DECIMAL(12,2) NOT NULL,
    "discountTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "feeTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(12,2) NOT NULL,
    "rateBreakdown" JSONB NOT NULL,
    "policySnapshot" JSONB NOT NULL,
    "rateRevision" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "reservationId" TEXT,
    "createdByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accommodation_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accommodation_reservation_rate_lines" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "quoteId" TEXT,
    "ratePlanId" TEXT,
    "kind" "AccommodationRateLineKind" NOT NULL,
    "basis" "AccommodationRateBasis" NOT NULL,
    "description" TEXT NOT NULL,
    "serviceDate" DATE,
    "periodStart" DATE,
    "periodEnd" DATE,
    "amount" DECIMAL(12,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "accommodation_reservation_rate_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "accommodation_rate_plans_tenantId_propertyId_model_status_idx" ON "accommodation_rate_plans"("tenantId", "propertyId", "model", "status");

-- CreateIndex
CREATE INDEX "accommodation_rate_plans_roomTypeId_model_status_idx" ON "accommodation_rate_plans"("roomTypeId", "model", "status");

-- CreateIndex
CREATE INDEX "accommodation_rate_plans_roomId_model_status_idx" ON "accommodation_rate_plans"("roomId", "model", "status");

-- CreateIndex
CREATE UNIQUE INDEX "accommodation_rate_plans_propertyId_code_key" ON "accommodation_rate_plans"("propertyId", "code");

-- CreateIndex
CREATE INDEX "accommodation_rate_prices_tenantId_propertyId_ratePlanId_st_idx" ON "accommodation_rate_prices"("tenantId", "propertyId", "ratePlanId", "startDate", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "accommodation_quotes_reservationId_key" ON "accommodation_quotes"("reservationId");

-- CreateIndex
CREATE INDEX "accommodation_quotes_tenantId_propertyId_expiresAt_idx" ON "accommodation_quotes"("tenantId", "propertyId", "expiresAt");

-- CreateIndex
CREATE INDEX "accommodation_quotes_roomId_checkIn_checkOut_idx" ON "accommodation_quotes"("roomId", "checkIn", "checkOut");

-- CreateIndex
CREATE INDEX "accommodation_reservation_rate_lines_tenantId_propertyId_re_idx" ON "accommodation_reservation_rate_lines"("tenantId", "propertyId", "reservationId");

-- CreateIndex
CREATE INDEX "accommodation_reservation_rate_lines_ratePlanId_idx" ON "accommodation_reservation_rate_lines"("ratePlanId");

-- CreateIndex
CREATE INDEX "reservations_propertyId_operatingModel_checkIn_idx" ON "reservations"("propertyId", "operatingModel", "checkIn");

-- CreateIndex
CREATE INDEX "reservations_ratePlanId_idx" ON "reservations"("ratePlanId");

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_ratePlanId_fkey" FOREIGN KEY ("ratePlanId") REFERENCES "accommodation_rate_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_rate_plans" ADD CONSTRAINT "accommodation_rate_plans_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_rate_plans" ADD CONSTRAINT "accommodation_rate_plans_roomTypeId_fkey" FOREIGN KEY ("roomTypeId") REFERENCES "room_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_rate_plans" ADD CONSTRAINT "accommodation_rate_plans_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_rate_prices" ADD CONSTRAINT "accommodation_rate_prices_ratePlanId_fkey" FOREIGN KEY ("ratePlanId") REFERENCES "accommodation_rate_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_quotes" ADD CONSTRAINT "accommodation_quotes_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_quotes" ADD CONSTRAINT "accommodation_quotes_ratePlanId_fkey" FOREIGN KEY ("ratePlanId") REFERENCES "accommodation_rate_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_quotes" ADD CONSTRAINT "accommodation_quotes_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_reservation_rate_lines" ADD CONSTRAINT "accommodation_reservation_rate_lines_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_reservation_rate_lines" ADD CONSTRAINT "accommodation_reservation_rate_lines_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "accommodation_quotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accommodation_reservation_rate_lines" ADD CONSTRAINT "accommodation_reservation_rate_lines_ratePlanId_fkey" FOREIGN KEY ("ratePlanId") REFERENCES "accommodation_rate_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Business invariants Prisma cannot express as schema attributes.
ALTER TABLE "accommodation_rate_plans"
  ADD CONSTRAINT "accommodation_rate_plans_target_xor_check"
    CHECK (("roomTypeId" IS NOT NULL) <> ("roomId" IS NOT NULL)),
  ADD CONSTRAINT "accommodation_rate_plans_valid_dates_check"
    CHECK ("validTo" IS NULL OR "validFrom" IS NULL OR "validTo" > "validFrom"),
  ADD CONSTRAINT "accommodation_rate_plans_stay_bounds_check"
    CHECK (("minStayNights" IS NULL OR "minStayNights" > 0) AND ("maxStayNights" IS NULL OR "maxStayNights" > 0) AND ("minStayNights" IS NULL OR "maxStayNights" IS NULL OR "maxStayNights" >= "minStayNights")),
  ADD CONSTRAINT "accommodation_rate_plans_weekly_remainder_check"
    CHECK ("weeklyRemainderNightlyAmount" IS NULL OR "weeklyRemainderNightlyAmount" >= 0),
  ADD CONSTRAINT "accommodation_rate_plans_currency_check"
    CHECK ("currency" = 'KES');

ALTER TABLE "accommodation_rate_prices"
  ADD CONSTRAINT "accommodation_rate_prices_dates_check"
    CHECK ("endDate" IS NULL OR "endDate" > "startDate"),
  ADD CONSTRAINT "accommodation_rate_prices_days_check"
    CHECK ("daysOfWeek" BETWEEN 1 AND 127),
  ADD CONSTRAINT "accommodation_rate_prices_amount_check"
    CHECK ("amount" >= 0);

ALTER TABLE "accommodation_quotes"
  ADD CONSTRAINT "accommodation_quotes_dates_check"
    CHECK ("checkOut" > "checkIn"),
  ADD CONSTRAINT "accommodation_quotes_totals_check"
    CHECK ("accommodationTotal" >= 0 AND "discountTotal" >= 0 AND "feeTotal" >= 0 AND "taxTotal" >= 0 AND "total" = "accommodationTotal" - "discountTotal" + "feeTotal" + "taxTotal"),
  ADD CONSTRAINT "accommodation_quotes_currency_check"
    CHECK ("currency" = 'KES');

ALTER TABLE "accommodation_reservation_rate_lines"
  ADD CONSTRAINT "accommodation_reservation_rate_lines_amount_check"
    CHECK (("kind" = 'DISCOUNT' AND "amount" <= 0) OR ("kind" <> 'DISCOUNT' AND "amount" >= 0)),
  ADD CONSTRAINT "accommodation_reservation_rate_lines_currency_check"
    CHECK ("currency" = 'KES');

-- Tenant RLS is mandatory on every new tenant-owned table. Policies use the
-- transaction-local tenant set by withTenant; FORCE prevents accidental
-- bypass by the table owner/application role.
DO $rls$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'accommodation_rate_plans', 'accommodation_rate_prices',
    'accommodation_quotes', 'accommodation_reservation_rate_lines'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING ("tenantId" = current_setting(''app.current_tenant_id'', true)) WITH CHECK ("tenantId" = current_setting(''app.current_tenant_id'', true))', table_name);
  END LOOP;
END
$rls$;

-- Referential scope is checked in PostgreSQL as well as in the service, so
-- direct SQL writers cannot cross tenant/property boundaries.
CREATE FUNCTION "accommodation_rate_plan_scope_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "properties" p WHERE p."id" = NEW."propertyId" AND p."tenantId" = NEW."tenantId") THEN
    RAISE EXCEPTION 'HC_RATE_PROPERTY_SCOPE: property is outside tenant' USING ERRCODE = '23514';
  END IF;
  IF NEW."roomTypeId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "room_types" rt WHERE rt."id" = NEW."roomTypeId" AND rt."propertyId" = NEW."propertyId" AND rt."tenantId" = NEW."tenantId"
  ) THEN
    RAISE EXCEPTION 'HC_RATE_ROOM_TYPE_SCOPE: room type is outside property/tenant' USING ERRCODE = '23514';
  END IF;
  IF NEW."roomId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "rooms" r WHERE r."id" = NEW."roomId" AND r."propertyId" = NEW."propertyId" AND r."tenantId" = NEW."tenantId"
  ) THEN
    RAISE EXCEPTION 'HC_RATE_UNIT_SCOPE: unit is outside property/tenant' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "accommodation_rate_plan_scope_guard"
  BEFORE INSERT OR UPDATE OF "tenantId", "propertyId", "roomTypeId", "roomId" ON "accommodation_rate_plans"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_rate_plan_scope_guard"();

CREATE FUNCTION "accommodation_rate_price_scope_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "accommodation_rate_plans" p WHERE p."id" = NEW."ratePlanId" AND p."tenantId" = NEW."tenantId" AND p."propertyId" = NEW."propertyId") THEN
    RAISE EXCEPTION 'HC_RATE_PRICE_SCOPE: rate plan is outside property/tenant' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "accommodation_rate_price_scope_guard"
  BEFORE INSERT OR UPDATE OF "tenantId", "propertyId", "ratePlanId" ON "accommodation_rate_prices"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_rate_price_scope_guard"();

CREATE FUNCTION "accommodation_rate_price_overlap_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('hc:rate-plan:' || NEW."ratePlanId", 0));
  IF EXISTS (
    SELECT 1 FROM "accommodation_rate_prices" p
    WHERE p."ratePlanId" = NEW."ratePlanId"
      AND p."priority" = NEW."priority"
      AND (p."daysOfWeek" & NEW."daysOfWeek") <> 0
      AND (TG_OP <> 'UPDATE' OR p."id" <> NEW."id")
      AND daterange(p."startDate", COALESCE(p."endDate", 'infinity'::date), '[)')
          && daterange(NEW."startDate", COALESCE(NEW."endDate", 'infinity'::date), '[)')
  ) THEN
    RAISE EXCEPTION 'HC_RATE_RULE_OVERLAP: same-priority rate rules overlap' USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "accommodation_rate_price_overlap_guard"
  BEFORE INSERT OR UPDATE ON "accommodation_rate_prices"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_rate_price_overlap_guard"();

CREATE FUNCTION "accommodation_quote_scope_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "rooms" r WHERE r."id" = NEW."roomId" AND r."propertyId" = NEW."propertyId" AND r."tenantId" = NEW."tenantId") THEN
    RAISE EXCEPTION 'HC_RATE_QUOTE_UNIT_SCOPE: unit is outside property/tenant' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "accommodation_rate_plans" p WHERE p."id" = NEW."ratePlanId" AND p."propertyId" = NEW."propertyId" AND p."tenantId" = NEW."tenantId" AND p."model" = NEW."operatingModel") THEN
    RAISE EXCEPTION 'HC_RATE_QUOTE_PLAN_SCOPE: plan is outside property/tenant/model' USING ERRCODE = '23514';
  END IF;
  IF NEW."reservationId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "reservations" r WHERE r."id" = NEW."reservationId" AND r."propertyId" = NEW."propertyId" AND r."tenantId" = NEW."tenantId") THEN
    RAISE EXCEPTION 'HC_RATE_QUOTE_RESERVATION_SCOPE: reservation is outside property/tenant' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "accommodation_quote_scope_guard"
  BEFORE INSERT OR UPDATE OF "tenantId", "propertyId", "roomId", "ratePlanId", "operatingModel", "reservationId" ON "accommodation_quotes"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_quote_scope_guard"();

CREATE FUNCTION "accommodation_rate_line_scope_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "reservations" r WHERE r."id" = NEW."reservationId" AND r."propertyId" = NEW."propertyId" AND r."tenantId" = NEW."tenantId") THEN
    RAISE EXCEPTION 'HC_RATE_LINE_RESERVATION_SCOPE: reservation is outside property/tenant' USING ERRCODE = '23514';
  END IF;
  IF NEW."ratePlanId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "accommodation_rate_plans" p WHERE p."id" = NEW."ratePlanId" AND p."propertyId" = NEW."propertyId" AND p."tenantId" = NEW."tenantId") THEN
    RAISE EXCEPTION 'HC_RATE_LINE_PLAN_SCOPE: rate plan is outside property/tenant' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "accommodation_rate_line_scope_guard"
  BEFORE INSERT ON "accommodation_reservation_rate_lines"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_rate_line_scope_guard"();

CREATE FUNCTION "accommodation_reservation_rate_scope_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."ratePlanId" IS NULL) <> (NEW."operatingModel" IS NULL) THEN
    RAISE EXCEPTION 'HC_RESERVATION_RATE_ATTRIBUTION: model and rate plan must be set together' USING ERRCODE = '23514';
  END IF;
  IF NEW."ratePlanId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "accommodation_rate_plans" p
    JOIN "rooms" r ON r."id" = NEW."roomId"
    WHERE p."id" = NEW."ratePlanId" AND p."tenantId" = NEW."tenantId"
      AND p."propertyId" = NEW."propertyId" AND p."model" = NEW."operatingModel"
      AND (p."roomId" = r."id" OR p."roomTypeId" = r."roomTypeId")
  ) THEN
    RAISE EXCEPTION 'HC_RESERVATION_RATE_SCOPE: rate plan does not match reservation unit/property/model' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "accommodation_reservation_rate_scope_guard"
  BEFORE INSERT OR UPDATE OF "tenantId", "propertyId", "roomId", "operatingModel", "ratePlanId" ON "reservations"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_reservation_rate_scope_guard"();

CREATE FUNCTION "accommodation_rate_line_quote_scope_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."quoteId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "accommodation_quotes" q
    WHERE q."id" = NEW."quoteId" AND q."tenantId" = NEW."tenantId"
      AND q."propertyId" = NEW."propertyId" AND q."reservationId" = NEW."reservationId"
      AND q."ratePlanId" = NEW."ratePlanId"
  ) THEN
    RAISE EXCEPTION 'HC_RATE_LINE_QUOTE_SCOPE: quote does not match accepted reservation pricing' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "accommodation_rate_line_quote_scope_guard"
  BEFORE INSERT ON "accommodation_reservation_rate_lines"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_rate_line_quote_scope_guard"();

CREATE FUNCTION "accommodation_rate_line_immutable"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Preserve the snapshot against application edits and direct deletion.
  -- A deliberate deletion of its parent reservation still cascades its
  -- dependent rows, which is required for privacy/tenant teardown paths.
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'HC_RATE_LINE_IMMUTABLE: accepted reservation rate lines cannot be changed or removed' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER "accommodation_rate_line_immutable"
  BEFORE UPDATE OR DELETE ON "accommodation_reservation_rate_lines"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_rate_line_immutable"();
