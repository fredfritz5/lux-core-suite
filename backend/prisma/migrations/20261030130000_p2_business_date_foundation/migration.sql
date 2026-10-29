-- Phase 2 business-date foundation (2026-10-30) — additive only; ordered after
--   20261028120000_p2_01_cashier_sessions, 20261029120000_p2_02_approval_engine, 20261030120000_p2_02a_approval_safety_closure.
--
-- Concepts kept apart on purpose:
--   * transaction timestamp  — an instant (UTC), already stored everywhere; NEVER rewritten or reinterpreted here;
--   * local calendar date    — derived from an instant + the property's IANA timezone (not stored);
--   * ACTIVE BUSINESS DATE   — the property's authoritative operating date, advanced only by an authorized person;
--   * business-day close     — an OPERATIONAL date rollover recorded in an append-only ledger (NOT an accounting close);
--   * cashier session period — unchanged (P2-01); a session may span several business dates.
-- Historical records get no business date: the date of an instant is derived from the rollover ledger and is unknown
-- (null) for anything before tracking began. Rollback = drop the two tables and the column; old code ignores them.

-- Property timezone: an IANA identifier (e.g. Africa/Nairobi). NULL = not configured. No default is assumed for existing
-- properties (a customer may be anywhere); the feature refuses to start until a person sets it.
ALTER TABLE "properties" ADD COLUMN "timezone" TEXT;
ALTER TABLE "properties" ADD CONSTRAINT "properties_timezone_shape" CHECK ("timezone" IS NULL OR ("timezone" ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)+$' OR "timezone" = 'UTC'));

-- ----------------------------------------------------------------------------------------------- current state
CREATE TABLE "property_business_dates" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "currentBusinessDate" DATE NOT NULL,
  -- The instant this business date became active (the start of its interval in the ledger).
  "activeSince" TIMESTAMP(3) NOT NULL,
  -- Timezone in force when the state last changed (the property's own setting may change later; history keeps its own).
  "timezone" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 0,
  "initializedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "property_business_dates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "property_business_dates_propertyId_key" ON "property_business_dates"("propertyId");
CREATE INDEX "property_business_dates_tenantId_idx" ON "property_business_dates"("tenantId");
ALTER TABLE "property_business_dates" ADD CONSTRAINT "property_business_dates_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "property_business_dates" ADD CONSTRAINT "property_business_dates_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "property_business_dates" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "property_business_dates" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "property_business_dates" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "property_business_dates" TO app_user;

-- The business date only ever moves forward by exactly one day, with a version bump; scope never changes. Whatever the
-- application does, the database refuses to skip, repeat or rewind a business date.
CREATE FUNCTION "property_business_dates_guard"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    IF NEW."tenantId" IS DISTINCT FROM OLD."tenantId" OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
       OR NEW."initializedByUserId" IS DISTINCT FROM OLD."initializedByUserId" THEN
        RAISE EXCEPTION 'business date scope is immutable' USING ERRCODE = '42501';
    END IF;
    IF NEW."currentBusinessDate" IS DISTINCT FROM OLD."currentBusinessDate" THEN
        IF NEW."currentBusinessDate" <> OLD."currentBusinessDate" + 1 THEN
            RAISE EXCEPTION 'the business date can only advance by exactly one day (% -> %)', OLD."currentBusinessDate", NEW."currentBusinessDate" USING ERRCODE = '42501';
        END IF;
        IF NEW."activeSince" <= OLD."activeSince" THEN
            RAISE EXCEPTION 'a new business date must become active after the previous one' USING ERRCODE = '42501';
        END IF;
        IF NEW."version" <> OLD."version" + 1 THEN
            RAISE EXCEPTION 'advancing the business date must increment the version' USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER "property_business_dates_guard"
    BEFORE UPDATE ON "property_business_dates"
    FOR EACH ROW EXECUTE FUNCTION "property_business_dates_guard"();

-- ----------------------------------------------------------------------------------------------- rollover ledger
-- One row per business date that has been closed: the interval [startedAt, closedAt) belongs to "businessDate".
-- Intervals are contiguous (the next one starts at this closedAt). Append-only: app_user holds SELECT + INSERT only and a
-- trigger rejects UPDATE; the date of any later instant is derived from here, so recorded history can never be reassigned.
CREATE TABLE "business_day_closures" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "businessDate" DATE NOT NULL,
  "nextBusinessDate" DATE NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL,
  "closedAt" TIMESTAMP(3) NOT NULL,
  "timezone" TEXT NOT NULL,
  "localCalendarDateAtClose" DATE NOT NULL,
  "closedBeforeCalendarEnd" BOOLEAN NOT NULL,
  "closedByUserId" TEXT NOT NULL,
  -- OPERATIONAL_ROLLOVER only: no accounting close, night audit or journal posting is implied.
  "closeKind" TEXT NOT NULL DEFAULT 'OPERATIONAL_ROLLOVER',
  "readiness" JSONB NOT NULL,
  "acknowledged" JSONB NOT NULL,
  "note" TEXT,
  CONSTRAINT "business_day_closures_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "business_day_closures_sequential" CHECK ("nextBusinessDate" = "businessDate" + 1),
  CONSTRAINT "business_day_closures_interval" CHECK ("closedAt" > "startedAt"),
  CONSTRAINT "business_day_closures_kind" CHECK ("closeKind" = 'OPERATIONAL_ROLLOVER')
);
CREATE UNIQUE INDEX "business_day_closures_propertyId_businessDate_key" ON "business_day_closures"("propertyId", "businessDate");
CREATE INDEX "business_day_closures_propertyId_closedAt_idx" ON "business_day_closures"("propertyId", "closedAt");
ALTER TABLE "business_day_closures" ADD CONSTRAINT "business_day_closures_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "business_day_closures" ADD CONSTRAINT "business_day_closures_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "business_day_closures" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "business_day_closures" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "business_day_closures" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT ON "business_day_closures" TO app_user;

CREATE FUNCTION "business_day_closures_no_update"() RETURNS trigger
    LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'the business-day ledger is append-only' USING ERRCODE = '42501';
END
$$;
CREATE TRIGGER "business_day_closures_no_update"
    BEFORE UPDATE ON "business_day_closures"
    FOR EACH ROW EXECUTE FUNCTION "business_day_closures_no_update"();
