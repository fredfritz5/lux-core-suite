-- Phase D3 continued: Order/booking models for the four remaining
-- appointment/booking-shaped Business Units — Spa (single appointment),
-- Conference & Events (venue booking, quote-priced), Pool & Recreation
-- (flat-cart activity/cabana booking, closer to Bar/Coffee Shop's shape),
-- Transportation (trip booking). Gym intentionally gets no new table this
-- pass — its existing GymMember/GymMembershipPlan models already are its
-- domain-shaped "order" (a membership sale/renewal), so gymMemberService
-- gains a sellMembership action instead of inventing a parallel model.
--
-- Hand-written and scoped, same reasoning as 20260826110000: a
-- `prisma migrate diff` against the live DB re-surfaces the same
-- pre-existing, unrelated drift (FK action normalization across other
-- Business Units, a menu_items column drop, a MediaCategory enum
-- rewrite) that has nothing to do with this change and is deliberately
-- excluded here.

CREATE TYPE "SpaAppointmentStatus" AS ENUM ('BOOKED', 'IN_PROGRESS', 'COMPLETED', 'PAID', 'CANCELLED', 'NO_SHOW');
CREATE TYPE "ConferenceBookingStatus" AS ENUM ('INQUIRY', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'PAID', 'CANCELLED');
CREATE TYPE "PoolBookingStatus" AS ENUM ('OPEN', 'COMPLETED', 'PAID', 'CANCELLED');
CREATE TYPE "PoolBookingItemKind" AS ENUM ('ACTIVITY', 'CABANA');
CREATE TYPE "TransferBookingStatus" AS ENUM ('REQUESTED', 'CONFIRMED', 'EN_ROUTE', 'COMPLETED', 'PAID', 'CANCELLED');

-- ============================================================
-- Spa Appointments
-- ============================================================

CREATE TABLE "spa_appointments" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "treatmentId" TEXT NOT NULL,
    "therapistId" TEXT,
    "roomId" TEXT,
    "guestName" TEXT,
    "staffId" TEXT,
    "startTime" TIMESTAMP(3) NOT NULL,
    "status" "SpaAppointmentStatus" NOT NULL DEFAULT 'BOOKED',
    "price" DECIMAL(10,2) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_appointments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "spa_appointments_tenantId_propertyId_idx" ON "spa_appointments"("tenantId", "propertyId");

ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_treatmentId_fkey" FOREIGN KEY ("treatmentId") REFERENCES "spa_treatments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "spa_therapists"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "spa_treatment_rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "spa_appointments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_appointments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_appointments"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_appointments" TO app_user;

-- ============================================================
-- Conference & Events Bookings
-- ============================================================

CREATE TABLE "conference_bookings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "seatingConfigurationId" TEXT,
    "clientName" TEXT NOT NULL,
    "staffId" TEXT,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "status" "ConferenceBookingStatus" NOT NULL DEFAULT 'INQUIRY',
    "quotedPrice" DECIMAL(10,2) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conference_bookings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "conference_bookings_tenantId_propertyId_idx" ON "conference_bookings"("tenantId", "propertyId");

ALTER TABLE "conference_bookings" ADD CONSTRAINT "conference_bookings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "conference_bookings" ADD CONSTRAINT "conference_bookings_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "conference_bookings" ADD CONSTRAINT "conference_bookings_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "conference_venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "conference_bookings" ADD CONSTRAINT "conference_bookings_seatingConfigurationId_fkey" FOREIGN KEY ("seatingConfigurationId") REFERENCES "conference_seating_configurations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "conference_bookings" ADD CONSTRAINT "conference_bookings_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "conference_bookings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conference_bookings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "conference_bookings"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "conference_bookings" TO app_user;

-- ============================================================
-- Pool & Recreation Bookings
-- ============================================================

CREATE TABLE "pool_bookings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "guestName" TEXT,
    "staffId" TEXT,
    "status" "PoolBookingStatus" NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pool_bookings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "pool_booking_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "poolBookingId" TEXT NOT NULL,
    "kind" "PoolBookingItemKind" NOT NULL,
    "activityId" TEXT,
    "cabanaId" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "pool_booking_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "pool_bookings_tenantId_propertyId_idx" ON "pool_bookings"("tenantId", "propertyId");
CREATE INDEX "pool_booking_items_tenantId_idx" ON "pool_booking_items"("tenantId");

ALTER TABLE "pool_bookings" ADD CONSTRAINT "pool_bookings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pool_bookings" ADD CONSTRAINT "pool_bookings_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pool_bookings" ADD CONSTRAINT "pool_bookings_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pool_booking_items" ADD CONSTRAINT "pool_booking_items_poolBookingId_fkey" FOREIGN KEY ("poolBookingId") REFERENCES "pool_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pool_booking_items" ADD CONSTRAINT "pool_booking_items_activityId_fkey" FOREIGN KEY ("activityId") REFERENCES "pool_activities"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "pool_booking_items" ADD CONSTRAINT "pool_booking_items_cabanaId_fkey" FOREIGN KEY ("cabanaId") REFERENCES "pool_cabanas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pool_bookings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pool_bookings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pool_bookings"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "pool_bookings" TO app_user;

ALTER TABLE "pool_booking_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "pool_booking_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "pool_booking_items"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "pool_booking_items" TO app_user;

-- ============================================================
-- Transportation Bookings
-- ============================================================

CREATE TABLE "transfer_bookings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "vehicleId" TEXT,
    "driverId" TEXT,
    "pickupLocationId" TEXT,
    "dropoffLocationId" TEXT,
    "guestName" TEXT,
    "staffId" TEXT,
    "scheduledTime" TIMESTAMP(3) NOT NULL,
    "status" "TransferBookingStatus" NOT NULL DEFAULT 'REQUESTED',
    "price" DECIMAL(10,2) NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transfer_bookings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "transfer_bookings_tenantId_propertyId_idx" ON "transfer_bookings"("tenantId", "propertyId");

ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "transfer_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "drivers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_pickupLocationId_fkey" FOREIGN KEY ("pickupLocationId") REFERENCES "transfer_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_dropoffLocationId_fkey" FOREIGN KEY ("dropoffLocationId") REFERENCES "transfer_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "transfer_bookings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transfer_bookings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "transfer_bookings"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "transfer_bookings" TO app_user;
