-- Phase 3 (shared workforce foundation, 2026-08-31) — WorkAssignment
-- (cross-Business-Unit "who's responsible for this, what's its status"),
-- plus StaffSkill/StaffCertification/StaffAvailability. All new tables,
-- nothing destructive.

CREATE TYPE "WorkAssignmentStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
CREATE TYPE "WorkAssignmentPriority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');
CREATE TYPE "StaffCertificationStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');
CREATE TYPE "StaffAvailabilityStatus" AS ENUM ('AVAILABLE', 'UNAVAILABLE', 'ON_LEAVE', 'OFF_DAY');

CREATE TABLE "work_assignments" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "businessUnitId" TEXT,
  "staffId" TEXT NOT NULL,
  "assignedEntityType" TEXT NOT NULL,
  "assignedEntityId" TEXT NOT NULL,
  "priority" "WorkAssignmentPriority" NOT NULL DEFAULT 'MEDIUM',
  "status" "WorkAssignmentStatus" NOT NULL DEFAULT 'PENDING',
  "dueAt" TIMESTAMP(3),
  "assignedByStaffId" TEXT,
  "notes" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "work_assignments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "work_assignments_tenantId_propertyId_staffId_status_idx" ON "work_assignments"("tenantId", "propertyId", "staffId", "status");
CREATE INDEX "work_assignments_tenantId_assignedEntityType_assignedEnti_idx" ON "work_assignments"("tenantId", "assignedEntityType", "assignedEntityId");
ALTER TABLE "work_assignments" ADD CONSTRAINT "work_assignments_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_assignments" ADD CONSTRAINT "work_assignments_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_assignments" ADD CONSTRAINT "work_assignments_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "work_assignments" ADD CONSTRAINT "work_assignments_assignedByStaffId_fkey" FOREIGN KEY ("assignedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "staff_skills" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_skills_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "staff_skills_tenantId_staffId_idx" ON "staff_skills"("tenantId", "staffId");
ALTER TABLE "staff_skills" ADD CONSTRAINT "staff_skills_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_skills" ADD CONSTRAINT "staff_skills_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "staff_certifications" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "issuingBody" TEXT,
  "issueDate" TIMESTAMP(3),
  "expiryDate" TIMESTAMP(3),
  "status" "StaffCertificationStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_certifications_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "staff_certifications_tenantId_staffId_idx" ON "staff_certifications"("tenantId", "staffId");
ALTER TABLE "staff_certifications" ADD CONSTRAINT "staff_certifications_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_certifications" ADD CONSTRAINT "staff_certifications_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "staff_availability" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "status" "StaffAvailabilityStatus" NOT NULL,
  "startDate" TIMESTAMP(3) NOT NULL,
  "endDate" TIMESTAMP(3) NOT NULL,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_availability_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "staff_availability_tenantId_staffId_idx" ON "staff_availability"("tenantId", "staffId");
ALTER TABLE "staff_availability" ADD CONSTRAINT "staff_availability_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "staff_availability" ADD CONSTRAINT "staff_availability_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
