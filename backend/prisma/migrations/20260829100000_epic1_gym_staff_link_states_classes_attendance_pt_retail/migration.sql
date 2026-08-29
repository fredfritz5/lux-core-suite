-- EPIC 1 gap-closure — Gym & Fitness. Mirrors the same discipline used
-- for Spa's own gap-closure migration.
--
-- 1. gym_trainers gains staffId — links the display/scheduling record to
--    the real workforce entity (Staff), same pattern as spa_therapists.
-- 2. gym_members gains guestId (self-submitted membership requests via
--    the Guest Portal land here).
-- 3. GymMembershipStatus gains PENDING and FROZEN. SUSPENDED can't be
--    removed from a live enum — it stays, inert, as a legacy value.
-- 4. Four wholly new transaction types, each distinct per the brief's
--    "distinguish membership-sale from attendance from PT-appointment
--    from retail-POS-sale": gym_classes/gym_class_bookings (a scheduled
--    class, capacity-N, no EXCLUDE constraint — see gymClassService's
--    application-level capacity check), gym_attendance (a plain
--    gym-floor check-in), gym_personal_training_appointments (a 1:1 PT
--    slot — same EXCLUDE-constraint double-booking guarantee as Spa's
--    appointments), gym_retail_sales (decrements the shared Inventory
--    ledger, same as Spa's retail sales).
-- 5. InventoryDepartment gains GYM.

-- 1. Trainer -> Staff link
ALTER TABLE "gym_trainers" ADD COLUMN "staffId" TEXT;
CREATE UNIQUE INDEX "gym_trainers_staffId_key" ON "gym_trainers"("staffId");
ALTER TABLE "gym_trainers" ADD CONSTRAINT "gym_trainers_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 2. Member -> Guest link
ALTER TABLE "gym_members" ADD COLUMN "guestId" TEXT;
ALTER TABLE "gym_members" ADD CONSTRAINT "gym_members_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. New membership states
ALTER TYPE "GymMembershipStatus" ADD VALUE 'PENDING' BEFORE 'ACTIVE';
ALTER TYPE "GymMembershipStatus" ADD VALUE 'FROZEN' AFTER 'ACTIVE';

-- 5. Inventory department for gym retail
ALTER TYPE "InventoryDepartment" ADD VALUE 'GYM' AFTER 'SPA';

-- 4a. Classes
CREATE TABLE "gym_classes" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "trainerId" TEXT,
    "capacity" INTEGER NOT NULL DEFAULT 10,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "price" DECIMAL(10,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gym_classes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "gym_classes_tenantId_propertyId_startTime_idx" ON "gym_classes"("tenantId", "propertyId", "startTime");
ALTER TABLE "gym_classes" ADD CONSTRAINT "gym_classes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_classes" ADD CONSTRAINT "gym_classes_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_classes" ADD CONSTRAINT "gym_classes_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "gym_trainers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "gym_classes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_classes" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "gym_classes" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_classes" TO app_user;

CREATE TYPE "GymClassBookingStatus" AS ENUM ('BOOKED', 'ATTENDED', 'NO_SHOW', 'CANCELLED');

CREATE TABLE "gym_class_bookings" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "classId" TEXT NOT NULL,
    "memberId" TEXT,
    "guestId" TEXT,
    "guestName" TEXT,
    "status" "GymClassBookingStatus" NOT NULL DEFAULT 'BOOKED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gym_class_bookings_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "gym_class_bookings_tenantId_propertyId_idx" ON "gym_class_bookings"("tenantId", "propertyId");
ALTER TABLE "gym_class_bookings" ADD CONSTRAINT "gym_class_bookings_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_class_bookings" ADD CONSTRAINT "gym_class_bookings_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_class_bookings" ADD CONSTRAINT "gym_class_bookings_classId_fkey" FOREIGN KEY ("classId") REFERENCES "gym_classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_class_bookings" ADD CONSTRAINT "gym_class_bookings_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "gym_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "gym_class_bookings" ADD CONSTRAINT "gym_class_bookings_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "gym_class_bookings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_class_bookings" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "gym_class_bookings" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_class_bookings" TO app_user;

-- 4b. Attendance
CREATE TABLE "gym_attendance" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "checkedInAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checkedOutAt" TIMESTAMP(3),

    CONSTRAINT "gym_attendance_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "gym_attendance_tenantId_propertyId_checkedInAt_idx" ON "gym_attendance"("tenantId", "propertyId", "checkedInAt");
ALTER TABLE "gym_attendance" ADD CONSTRAINT "gym_attendance_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_attendance" ADD CONSTRAINT "gym_attendance_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_attendance" ADD CONSTRAINT "gym_attendance_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "gym_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_attendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_attendance" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "gym_attendance" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_attendance" TO app_user;

-- 4c. Personal Training appointments — same double-booking mechanism as
-- spa_appointments (EXCLUDE USING gist on trainerId + time range).
CREATE TYPE "GymPTAppointmentStatus" AS ENUM ('BOOKED', 'COMPLETED', 'PAID', 'CANCELLED', 'NO_SHOW');

CREATE TABLE "gym_personal_training_appointments" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "memberId" TEXT,
    "guestId" TEXT,
    "guestName" TEXT,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "status" "GymPTAppointmentStatus" NOT NULL DEFAULT 'BOOKED',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gym_personal_training_appointments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "gym_pt_appointments_tenantId_propertyId_startTime_idx" ON "gym_personal_training_appointments"("tenantId", "propertyId", "startTime");
ALTER TABLE "gym_personal_training_appointments" ADD CONSTRAINT "gym_pt_appointments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_personal_training_appointments" ADD CONSTRAINT "gym_pt_appointments_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_personal_training_appointments" ADD CONSTRAINT "gym_pt_appointments_trainerId_fkey" FOREIGN KEY ("trainerId") REFERENCES "gym_trainers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_personal_training_appointments" ADD CONSTRAINT "gym_pt_appointments_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "gym_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "gym_personal_training_appointments" ADD CONSTRAINT "gym_pt_appointments_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "gym_personal_training_appointments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_personal_training_appointments" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "gym_personal_training_appointments" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_personal_training_appointments" TO app_user;

ALTER TABLE "gym_personal_training_appointments" ADD CONSTRAINT no_overlapping_trainer_appointments
  EXCLUDE USING gist (
    "trainerId" WITH =,
    tsrange("startTime", "endsAt") WITH &&
  )
  WHERE ("status" NOT IN ('CANCELLED', 'NO_SHOW'));

-- 4d. Retail sales
CREATE TABLE "gym_retail_sales" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL,
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "memberId" TEXT,
    "guestName" TEXT,
    "staffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gym_retail_sales_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "gym_retail_sales_tenantId_propertyId_idx" ON "gym_retail_sales"("tenantId", "propertyId");
ALTER TABLE "gym_retail_sales" ADD CONSTRAINT "gym_retail_sales_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_retail_sales" ADD CONSTRAINT "gym_retail_sales_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_retail_sales" ADD CONSTRAINT "gym_retail_sales_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_retail_sales" ADD CONSTRAINT "gym_retail_sales_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "gym_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "gym_retail_sales" ADD CONSTRAINT "gym_retail_sales_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "gym_retail_sales" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_retail_sales" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "gym_retail_sales" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_retail_sales" TO app_user;
