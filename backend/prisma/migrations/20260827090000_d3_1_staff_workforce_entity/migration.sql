-- Phase D3.1 (Business Unit Operational Completeness Program) — introduces
-- Staff as the real workforce entity, separate from User (login access).
-- Every existing User becomes exactly one Staff row, and — the key trick
-- that makes this migration safe without a separate backfill script —
-- each backfilled Staff row reuses its source User's own id
-- (staff.id = users.id for every row created here). Every existing
-- foreign key that stored a User id (staff_shifts.userId,
-- leave_requests.userId/approvedByUserId, guest_service_requests/
-- kitchen_orders/maintenance_tasks' assignment columns, and every D3
-- sales/booking model's staffId) already contains a value that is,
-- after this backfill, a valid Staff id too — so no value needs to be
-- rewritten, only each column's name (where it changes) and its FK
-- target table (from users to staff).
--
-- Verified before writing this migration: every FK constraint and index
-- name referenced below (DROP CONSTRAINT/RENAME) was queried directly
-- against the live dev database and matches exactly.

-- ============================================================
-- 1. Create the staff table
-- ============================================================

CREATE TABLE "staff" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT,
    "fullName" TEXT NOT NULL,
    "employeeNumber" TEXT,
    "jobTitle" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "hireDate" TIMESTAMP(3),
    "employmentStatus" "EmploymentStatus" NOT NULL DEFAULT 'ACTIVE',
    "managerId" TEXT,
    "primaryPropertyId" TEXT,
    "primaryBusinessUnitId" TEXT,
    "responsibilities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "staff_userId_key" ON "staff"("userId");
CREATE INDEX "staff_tenantId_idx" ON "staff"("tenantId");
CREATE INDEX "staff_tenantId_primaryPropertyId_idx" ON "staff"("tenantId", "primaryPropertyId");

ALTER TABLE "staff" ADD CONSTRAINT "staff_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff" ADD CONSTRAINT "staff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "staff" ADD CONSTRAINT "staff_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "staff" ADD CONSTRAINT "staff_primaryPropertyId_fkey" FOREIGN KEY ("primaryPropertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "staff" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "staff"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "staff" TO app_user;

-- ============================================================
-- 2. Backfill: one Staff row per existing User, id-mirrored
-- ============================================================

INSERT INTO "staff" (
  "id", "tenantId", "userId", "fullName", "employeeNumber", "jobTitle",
  "phone", "hireDate", "employmentStatus", "managerId", "primaryPropertyId",
  "primaryBusinessUnitId", "createdAt"
)
SELECT
  u."id",
  u."tenantId",
  u."id",
  COALESCE(u."fullName", u."email"),
  u."employeeNumber",
  u."jobTitle",
  u."phone",
  u."hireDate",
  COALESCE(u."employmentStatus", 'ACTIVE'),
  u."managerId",
  u."primaryPropertyId",
  u."primaryBusinessUnitId",
  u."createdAt"
FROM "users" u;

-- ============================================================
-- 3. staff_shifts: userId -> staffId (rename, FK retarget)
-- ============================================================

ALTER TABLE "staff_shifts" DROP CONSTRAINT "staff_shifts_userId_fkey";
ALTER TABLE "staff_shifts" RENAME COLUMN "userId" TO "staffId";
DROP INDEX "staff_shifts_userId_date_period_key";
CREATE UNIQUE INDEX "staff_shifts_staffId_date_period_key" ON "staff_shifts"("staffId", "date", "period");
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================
-- 4. leave_requests: userId -> staffId, approvedByUserId -> approvedByStaffId
-- ============================================================

ALTER TABLE "leave_requests" DROP CONSTRAINT "leave_requests_userId_fkey";
ALTER TABLE "leave_requests" DROP CONSTRAINT "leave_requests_approvedByUserId_fkey";
ALTER TABLE "leave_requests" RENAME COLUMN "userId" TO "staffId";
ALTER TABLE "leave_requests" RENAME COLUMN "approvedByUserId" TO "approvedByStaffId";
DROP INDEX "leave_requests_userId_idx";
CREATE INDEX "leave_requests_staffId_idx" ON "leave_requests"("staffId");
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_approvedByStaffId_fkey" FOREIGN KEY ("approvedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================
-- 5. guest_service_requests: assignedToUserId -> assignedToStaffId
-- ============================================================

ALTER TABLE "guest_service_requests" DROP CONSTRAINT "guest_service_requests_assignedToUserId_fkey";
ALTER TABLE "guest_service_requests" RENAME COLUMN "assignedToUserId" TO "assignedToStaffId";
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_assignedToStaffId_fkey" FOREIGN KEY ("assignedToStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================
-- 6. kitchen_orders: assignedToUserId -> assignedToStaffId
-- ============================================================

ALTER TABLE "kitchen_orders" DROP CONSTRAINT "kitchen_orders_assignedToUserId_fkey";
ALTER TABLE "kitchen_orders" RENAME COLUMN "assignedToUserId" TO "assignedToStaffId";
ALTER TABLE "kitchen_orders" ADD CONSTRAINT "kitchen_orders_assignedToStaffId_fkey" FOREIGN KEY ("assignedToStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================
-- 7. maintenance_tasks: reportedByUserId/assignedToUserId -> Staff
-- ============================================================

ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "maintenance_tasks_reportedByUserId_fkey";
ALTER TABLE "maintenance_tasks" DROP CONSTRAINT "maintenance_tasks_assignedToUserId_fkey";
ALTER TABLE "maintenance_tasks" RENAME COLUMN "reportedByUserId" TO "reportedByStaffId";
ALTER TABLE "maintenance_tasks" RENAME COLUMN "assignedToUserId" TO "assignedToStaffId";
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_reportedByStaffId_fkey" FOREIGN KEY ("reportedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_assignedToStaffId_fkey" FOREIGN KEY ("assignedToStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ============================================================
-- 8. D3 sales/booking models: staffId FK retarget only (column
--    name is unchanged on every one of these — only the FK target
--    table moves from users to staff)
-- ============================================================

ALTER TABLE "bar_orders" DROP CONSTRAINT "bar_orders_staffId_fkey";
ALTER TABLE "bar_orders" ADD CONSTRAINT "bar_orders_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_orders" DROP CONSTRAINT "coffee_shop_orders_staffId_fkey";
ALTER TABLE "coffee_shop_orders" ADD CONSTRAINT "coffee_shop_orders_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "spa_appointments" DROP CONSTRAINT "spa_appointments_staffId_fkey";
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "conference_bookings" DROP CONSTRAINT "conference_bookings_staffId_fkey";
ALTER TABLE "conference_bookings" ADD CONSTRAINT "conference_bookings_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pool_bookings" DROP CONSTRAINT "pool_bookings_staffId_fkey";
ALTER TABLE "pool_bookings" ADD CONSTRAINT "pool_bookings_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "transfer_bookings" DROP CONSTRAINT "transfer_bookings_staffId_fkey";
ALTER TABLE "transfer_bookings" ADD CONSTRAINT "transfer_bookings_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
