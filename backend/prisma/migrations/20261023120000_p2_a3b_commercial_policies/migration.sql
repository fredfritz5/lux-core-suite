CREATE TYPE "AccommodationCommercialPolicyStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');
CREATE TYPE "AccommodationChannelEventStatus" AS ENUM ('RECEIVED', 'ACCEPTED', 'DUPLICATE', 'REJECTED', 'REVIEW_REQUIRED');

ALTER TABLE "channels" ADD COLUMN "operatingModel" "AccommodationOperatingModel",
  ADD COLUMN "accommodationRatePlanId" TEXT;
ALTER TABLE "channels" ADD CONSTRAINT "channels_accommodationRatePlanId_fkey"
  FOREIGN KEY ("accommodationRatePlanId") REFERENCES "accommodation_rate_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "channels_accommodationRatePlanId_idx" ON "channels"("accommodationRatePlanId");

CREATE TABLE "accommodation_commercial_policies" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "status" "AccommodationCommercialPolicyStatus" NOT NULL DEFAULT 'DRAFT',
  "effectiveFrom" DATE,
  "effectiveTo" DATE,
  "currencyCodes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "rules" JSONB NOT NULL,
  "createdByStaffId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "accommodation_commercial_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "accommodation_commercial_policies_version_check" CHECK ("version" > 0),
  CONSTRAINT "accommodation_commercial_policies_dates_check" CHECK ("effectiveTo" IS NULL OR "effectiveFrom" IS NULL OR "effectiveTo" > "effectiveFrom")
);
CREATE UNIQUE INDEX "accommodation_commercial_policies_propertyId_version_key" ON "accommodation_commercial_policies"("propertyId", "version");
CREATE INDEX "accommodation_commercial_policies_tenantId_propertyId_status_effectiveFrom_effectiveTo_idx" ON "accommodation_commercial_policies"("tenantId", "propertyId", "status", "effectiveFrom", "effectiveTo");
ALTER TABLE "accommodation_commercial_policies" ADD CONSTRAINT "accommodation_commercial_policies_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "accommodation_channel_events" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "channelId" TEXT NOT NULL,
  "externalUid" TEXT NOT NULL,
  "status" "AccommodationChannelEventStatus" NOT NULL DEFAULT 'RECEIVED',
  "checkIn" DATE,
  "checkOut" DATE,
  "mappedModel" "AccommodationOperatingModel",
  "ratePlanId" TEXT,
  "reason" TEXT,
  "payload" JSONB NOT NULL,
  "reservationId" TEXT,
  "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "reviewedByStaffId" TEXT,
  CONSTRAINT "accommodation_channel_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "accommodation_channel_events_dates_check" CHECK ("checkIn" IS NULL OR "checkOut" IS NULL OR "checkOut" > "checkIn")
);
CREATE UNIQUE INDEX "accommodation_channel_events_channelId_externalUid_key" ON "accommodation_channel_events"("channelId", "externalUid");
CREATE INDEX "accommodation_channel_events_tenantId_propertyId_status_lastSeenAt_idx" ON "accommodation_channel_events"("tenantId", "propertyId", "status", "lastSeenAt");
ALTER TABLE "accommodation_channel_events" ADD CONSTRAINT "accommodation_channel_events_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "accommodation_channel_events" ADD CONSTRAINT "accommodation_channel_events_ratePlanId_fkey" FOREIGN KEY ("ratePlanId") REFERENCES "accommodation_rate_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "accommodation_channel_events" ADD CONSTRAINT "accommodation_channel_events_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "accommodation_rate_plans" DROP CONSTRAINT "accommodation_rate_plans_currency_check",
  ADD CONSTRAINT "accommodation_rate_plans_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "accommodation_quotes" DROP CONSTRAINT "accommodation_quotes_currency_check",
  ADD COLUMN "commercialPolicyId" TEXT,
  ADD COLUMN "requiredDeposit" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "taxAddedToTotal" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD CONSTRAINT "accommodation_quotes_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "accommodation_quotes" DROP CONSTRAINT "accommodation_quotes_totals_check",
  ADD CONSTRAINT "accommodation_quotes_totals_check" CHECK ("accommodationTotal" >= 0 AND "discountTotal" >= 0 AND "feeTotal" >= 0 AND "taxTotal" >= 0 AND "taxAddedToTotal" >= 0 AND "requiredDeposit" >= 0 AND "total" = "accommodationTotal" - "discountTotal" + "feeTotal" + "taxAddedToTotal");
ALTER TABLE "accommodation_reservation_rate_lines" DROP CONSTRAINT "accommodation_reservation_rate_lines_currency_check",
  ADD CONSTRAINT "accommodation_reservation_rate_lines_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
ALTER TABLE "accommodation_quotes" ADD CONSTRAINT "accommodation_quotes_commercialPolicyId_fkey" FOREIGN KEY ("commercialPolicyId") REFERENCES "accommodation_commercial_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Migrations are created by the dedicated migrator role; explicitly grant the
-- runtime role access because PostgreSQL default privileges are role-specific
-- and the isolated test cluster may apply migration history under a different
-- migrator role than the original A3b migration.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "accommodation_rate_plans",
  "accommodation_rate_prices",
  "accommodation_quotes",
  "accommodation_reservation_rate_lines",
  "accommodation_commercial_policies",
  "accommodation_channel_events"
TO app_user;

DO $rls$
BEGIN
  ALTER TABLE "accommodation_commercial_policies" ENABLE ROW LEVEL SECURITY;
  ALTER TABLE "accommodation_commercial_policies" FORCE ROW LEVEL SECURITY;
  CREATE POLICY tenant_isolation ON "accommodation_commercial_policies"
    USING ("tenantId" = current_setting('app.current_tenant_id', true))
    WITH CHECK ("tenantId" = current_setting('app.current_tenant_id', true));
END
$rls$;

ALTER TABLE "accommodation_channel_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "accommodation_channel_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "accommodation_channel_events"
  USING ("tenantId" = current_setting('app.current_tenant_id', true))
  WITH CHECK ("tenantId" = current_setting('app.current_tenant_id', true));

CREATE FUNCTION "accommodation_channel_event_scope_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "channels" c JOIN "rooms" r ON r."id" = c."roomId"
    WHERE c."id" = NEW."channelId" AND c."tenantId" = NEW."tenantId"
      AND r."propertyId" = NEW."propertyId" AND r."tenantId" = NEW."tenantId") THEN
    RAISE EXCEPTION 'HC_CHANNEL_EVENT_SCOPE: channel is outside property/tenant' USING ERRCODE = '23514';
  END IF;
  IF NEW."ratePlanId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "accommodation_rate_plans" p
    WHERE p."id" = NEW."ratePlanId" AND p."tenantId" = NEW."tenantId" AND p."propertyId" = NEW."propertyId"
      AND p."model" = NEW."mappedModel") THEN
    RAISE EXCEPTION 'HC_CHANNEL_EVENT_RATE_SCOPE: rate plan is outside event property/model' USING ERRCODE = '23514';
  END IF;
  IF NEW."reservationId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "reservations" r
    WHERE r."id" = NEW."reservationId" AND r."tenantId" = NEW."tenantId" AND r."propertyId" = NEW."propertyId") THEN
    RAISE EXCEPTION 'HC_CHANNEL_EVENT_RESERVATION_SCOPE: reservation is outside property/tenant' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "accommodation_channel_event_scope_guard"
  BEFORE INSERT OR UPDATE ON "accommodation_channel_events"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_channel_event_scope_guard"();

CREATE FUNCTION "channel_accommodation_mapping_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW."operatingModel" IS NULL) <> (NEW."accommodationRatePlanId" IS NULL) THEN
    RAISE EXCEPTION 'HC_CHANNEL_MAPPING_PAIR: set both operating model and rate plan' USING ERRCODE = '23514';
  END IF;
  IF NEW."accommodationRatePlanId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "accommodation_rate_plans" p JOIN "rooms" r ON r."id" = NEW."roomId"
    WHERE p."id" = NEW."accommodationRatePlanId" AND p."tenantId" = NEW."tenantId"
      AND p."propertyId" = r."propertyId" AND p."model" = NEW."operatingModel"
  ) THEN
    RAISE EXCEPTION 'HC_CHANNEL_MAPPING_SCOPE: rate plan does not match channel room/property/model' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "channel_accommodation_mapping_guard"
  BEFORE INSERT OR UPDATE OF "tenantId", "roomId", "operatingModel", "accommodationRatePlanId" ON "channels"
  FOR EACH ROW EXECUTE FUNCTION "channel_accommodation_mapping_guard"();

CREATE FUNCTION "accommodation_commercial_policy_scope_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "properties" p WHERE p."id" = NEW."propertyId" AND p."tenantId" = NEW."tenantId") THEN
    RAISE EXCEPTION 'HC_COMMERCIAL_POLICY_SCOPE: property is outside tenant' USING ERRCODE = '23514';
  END IF;
  IF NEW."status" = 'ACTIVE' AND EXISTS (
    SELECT 1 FROM "accommodation_commercial_policies" p WHERE p."propertyId" = NEW."propertyId"
      AND p."status" = 'ACTIVE' AND p."id" <> NEW."id"
      AND daterange(p."effectiveFrom", COALESCE(p."effectiveTo", 'infinity'::date), '[)')
          && daterange(NEW."effectiveFrom", COALESCE(NEW."effectiveTo", 'infinity'::date), '[)')
  ) THEN
    RAISE EXCEPTION 'HC_COMMERCIAL_POLICY_OVERLAP: active policy dates overlap' USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "accommodation_commercial_policy_scope_guard"
  BEFORE INSERT OR UPDATE ON "accommodation_commercial_policies"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_commercial_policy_scope_guard"();

CREATE FUNCTION "accommodation_quote_policy_scope_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."commercialPolicyId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "accommodation_commercial_policies" p WHERE p."id" = NEW."commercialPolicyId"
      AND p."tenantId" = NEW."tenantId" AND p."propertyId" = NEW."propertyId"
  ) THEN
    RAISE EXCEPTION 'HC_QUOTE_POLICY_SCOPE: policy is outside property/tenant' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER "accommodation_quote_policy_scope_guard"
  BEFORE INSERT OR UPDATE OF "tenantId", "propertyId", "commercialPolicyId" ON "accommodation_quotes"
  FOR EACH ROW EXECUTE FUNCTION "accommodation_quote_policy_scope_guard"();
