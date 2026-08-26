-- Phase D3, step 1 of the sequence: additive only, mirroring exactly the
-- staged approach used for Phase D2's Business Unit propertyId rollout.
-- Covers: staff profile fields on users, real clock-in/out on
-- staff_shifts, the new leave_requests table, optional work-allocation
-- (assignedToUserId) on guest_service_requests/kitchen_orders, the new
-- bar_orders/bar_order_items tables (Master POS pattern-setter), and the
-- Payment generalization (propertyId/businessUnitId added NULLABLE here
-- — every existing Payment row has a reservation today, so a dedicated
-- backfill script sets both from reservation.propertyId/"accommodation"
-- before a follow-up migration enforces NOT NULL, same discipline as
-- 20260825120000/20260825130000).

-- ============================================================
-- Users: staff profile
-- ============================================================

CREATE TYPE "EmploymentStatus" AS ENUM ('ACTIVE', 'ON_LEAVE', 'TERMINATED');

ALTER TABLE "users" ADD COLUMN "fullName" TEXT;
ALTER TABLE "users" ADD COLUMN "employeeNumber" TEXT;
ALTER TABLE "users" ADD COLUMN "jobTitle" TEXT;
ALTER TABLE "users" ADD COLUMN "phone" TEXT;
ALTER TABLE "users" ADD COLUMN "hireDate" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN "employmentStatus" "EmploymentStatus" DEFAULT 'ACTIVE';
ALTER TABLE "users" ADD COLUMN "managerId" TEXT;
ALTER TABLE "users" ADD COLUMN "primaryPropertyId" TEXT;
ALTER TABLE "users" ADD COLUMN "primaryBusinessUnitId" TEXT;

ALTER TABLE "users" ADD CONSTRAINT "users_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "users" ADD CONSTRAINT "users_primaryPropertyId_fkey" FOREIGN KEY ("primaryPropertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "users_primaryPropertyId_idx" ON "users"("primaryPropertyId");

-- ============================================================
-- Staff Shifts: real attendance (clock-in/out layered on the existing
-- period-based schedule, not a disconnected parallel table)
-- ============================================================

ALTER TYPE "ShiftAttendanceStatus" ADD VALUE 'ON_LEAVE';
ALTER TYPE "ShiftAttendanceStatus" ADD VALUE 'EARLY_DEPARTURE';
ALTER TYPE "ShiftAttendanceStatus" ADD VALUE 'OVERTIME';

ALTER TABLE "staff_shifts" ADD COLUMN "scheduledStart" TIMESTAMP(3);
ALTER TABLE "staff_shifts" ADD COLUMN "scheduledEnd" TIMESTAMP(3);
ALTER TABLE "staff_shifts" ADD COLUMN "actualClockIn" TIMESTAMP(3);
ALTER TABLE "staff_shifts" ADD COLUMN "actualClockOut" TIMESTAMP(3);
ALTER TABLE "staff_shifts" ADD COLUMN "lateMinutes" INTEGER;
ALTER TABLE "staff_shifts" ADD COLUMN "overtimeMinutes" INTEGER;

-- ============================================================
-- Leave requests (new module — request/approval foundation only)
-- ============================================================

CREATE TYPE "LeaveType" AS ENUM ('ANNUAL', 'SICK', 'UNPAID', 'OTHER');
CREATE TYPE "LeaveStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "leave_requests" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "LeaveType" NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "reason" TEXT,
    "status" "LeaveStatus" NOT NULL DEFAULT 'PENDING',
    "approvedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "leave_requests_tenantId_propertyId_idx" ON "leave_requests"("tenantId", "propertyId");
CREATE INDEX "leave_requests_userId_idx" ON "leave_requests"("userId");

ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "leave_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "leave_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "leave_requests"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "leave_requests" TO app_user;

-- ============================================================
-- Work allocation: optional staff assignment
-- ============================================================

ALTER TABLE "guest_service_requests" ADD COLUMN "assignedToUserId" TEXT;
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "kitchen_orders" ADD COLUMN "assignedToUserId" TEXT;
ALTER TABLE "kitchen_orders" ADD CONSTRAINT "kitchen_orders_assignedToUserId_fkey" FOREIGN KEY ("assignedToUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================
-- Bar Orders (Master POS pattern-setter — see schema.prisma comment)
-- ============================================================

CREATE TYPE "BarOrderStatus" AS ENUM ('OPEN', 'PREPARING', 'SERVED', 'PAID', 'CANCELLED');

CREATE TABLE "bar_orders" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "tableId" TEXT,
    "seatId" TEXT,
    "guestName" TEXT,
    "staffId" TEXT,
    "status" "BarOrderStatus" NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bar_orders_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "bar_order_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "barOrderId" TEXT NOT NULL,
    "drinkId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "bar_order_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "bar_orders_tenantId_propertyId_idx" ON "bar_orders"("tenantId", "propertyId");
CREATE INDEX "bar_order_items_barOrderId_idx" ON "bar_order_items"("barOrderId");

ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "bar_tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_seatId_fkey" FOREIGN KEY ("seatId") REFERENCES "bar_seats"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bar_order_items" ADD CONSTRAINT "bar_order_items_barOrderId_fkey" FOREIGN KEY ("barOrderId") REFERENCES "bar_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bar_order_items" ADD CONSTRAINT "bar_order_items_drinkId_fkey" FOREIGN KEY ("drinkId") REFERENCES "bar_drinks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "bar_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_orders"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_orders" TO app_user;

ALTER TABLE "bar_order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bar_order_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "bar_order_items"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "bar_order_items" TO app_user;

-- ============================================================
-- Payment generalization — additive/nullable only, this migration.
-- reservationId becomes optional; propertyId/businessUnitId/
-- referenceType/referenceId are new and start nullable, backfilled by
-- scripts/backfillPaymentPropertyAndBusinessUnit.ts, then enforced
-- NOT NULL by the follow-up migration.
-- ============================================================

ALTER TABLE "payments" ALTER COLUMN "reservationId" DROP NOT NULL;
ALTER TABLE "payments" ADD COLUMN "propertyId" TEXT;
ALTER TABLE "payments" ADD COLUMN "businessUnitId" TEXT;
ALTER TABLE "payments" ADD COLUMN "referenceType" TEXT;
ALTER TABLE "payments" ADD COLUMN "referenceId" TEXT;

DROP INDEX "payments_tenantId_idx";
CREATE INDEX "payments_tenantId_propertyId_idx" ON "payments"("tenantId", "propertyId");
CREATE INDEX "payments_tenantId_businessUnitId_idx" ON "payments"("tenantId", "businessUnitId");

ALTER TABLE "payments" ADD CONSTRAINT "payments_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
