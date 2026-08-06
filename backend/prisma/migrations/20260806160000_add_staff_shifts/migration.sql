-- CreateEnum
CREATE TYPE "ShiftPeriod" AS ENUM ('MORNING', 'AFTERNOON', 'NIGHT');

-- CreateEnum
CREATE TYPE "ShiftAttendanceStatus" AS ENUM ('SCHEDULED', 'PRESENT', 'ABSENT', 'LATE');

-- CreateTable
CREATE TABLE "staff_shifts" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "period" "ShiftPeriod" NOT NULL,
    "status" "ShiftAttendanceStatus" NOT NULL DEFAULT 'SCHEDULED',
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "staff_shifts_userId_date_period_key" ON "staff_shifts"("userId", "date", "period");

-- CreateIndex
CREATE INDEX "staff_shifts_tenantId_propertyId_date_idx" ON "staff_shifts"("tenantId", "propertyId", "date");

-- AddForeignKey
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_shifts" ADD CONSTRAINT "staff_shifts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "staff_shifts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "staff_shifts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "staff_shifts"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "staff_shifts" TO app_user;

-- No permission backfill needed — Staff scheduling reuses the existing
-- "staff" resource (already GM/Owner-only), not a new one.
