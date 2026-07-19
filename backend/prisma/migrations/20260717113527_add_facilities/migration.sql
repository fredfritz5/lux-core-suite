-- CreateEnum
CREATE TYPE "FacilityType" AS ENUM ('EVENT_SPACE', 'CONFERENCE_ROOM', 'POOL', 'GYM', 'SPA', 'RESTAURANT_TABLE', 'OTHER');

-- CreateEnum
CREATE TYPE "FacilityPricingMode" AS ENUM ('HOURLY', 'FLAT');

-- CreateEnum
CREATE TYPE "FacilityBookingStatus" AS ENUM ('CONFIRMED', 'CANCELLED');

-- AlterTable: which facility types this tenant is allowed to use at all —
-- Super Admin's plan/tier-gating lever. An empty array (the default) means
-- no facility types are enabled yet.
ALTER TABLE "tenants" ADD COLUMN "enabledFacilityTypes" "FacilityType"[] NOT NULL DEFAULT ARRAY[]::"FacilityType"[];

-- CreateTable
CREATE TABLE "facilities" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "type" "FacilityType" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "capacity" INTEGER,
    "settings" JSONB,
    "pricingMode" "FacilityPricingMode" NOT NULL DEFAULT 'HOURLY',
    "basePrice" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "facilities_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "facilities_tenantId_idx" ON "facilities"("tenantId");

ALTER TABLE "facilities" ADD CONSTRAINT "facilities_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "facilities" ADD CONSTRAINT "facilities_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "facility_bookings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "facilityId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "FacilityBookingStatus" NOT NULL DEFAULT 'CONFIRMED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "facility_bookings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "facility_bookings_tenantId_idx" ON "facility_bookings"("tenantId");

ALTER TABLE "facility_bookings" ADD CONSTRAINT "facility_bookings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "facility_bookings" ADD CONSTRAINT "facility_bookings_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "facilities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "facility_bookings" ADD CONSTRAINT "facility_bookings_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- btree_gist already exists (created by the reservation ledger migration),
-- but IF NOT EXISTS keeps this migration safe to read on its own.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- The actual double-booking guard for facilities — the exact same
-- mechanism as reservations' no_overlapping_reservations constraint, just
-- keyed on facilityId + a timestamp range instead of roomId + a date range.
-- Postgres itself refuses to commit a facility booking whose time range
-- overlaps an existing CONFIRMED booking for that same facility.
ALTER TABLE "facility_bookings" ADD CONSTRAINT no_overlapping_facility_bookings
  EXCLUDE USING gist (
    "facilityId" WITH =,
    tsrange("startsAt", "endsAt") WITH &&
  )
  WHERE ("status" = 'CONFIRMED');

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "facilities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "facilities" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "facilities"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "facilities" TO app_user;

ALTER TABLE "facility_bookings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "facility_bookings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "facility_bookings"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "facility_bookings" TO app_user;
