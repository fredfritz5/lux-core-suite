-- Import-I (Excel bulk import — validation & preview only, 2026-10-09).
--
-- Additive only: two new enums and two new tables for import METADATA
-- (ImportJob, ImportIssue). No existing table, column, constraint, or
-- policy is altered; no operational hospitality model (Room, RoomType,
-- Staff, Payment, Reservation, Inventory) is touched. ImportRowResult is
-- deliberately not created — nothing executes in Import-I.
--
-- Hand-written from `prisma migrate diff`'s output rather than taken
-- verbatim: that diff also contains pre-existing, unrelated constraint/
-- index-name drift across ~50 other tables that this package must not
-- touch — same discipline as WP-6 and every migration since Phase 1.1.
-- Only the CREATE TYPE/TABLE/INDEX/FK statements for the two new tables
-- are included, plus the RLS policy and grants below.

-- CreateEnum
CREATE TYPE "ImportJobStatus" AS ENUM ('VALIDATED', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ImportIssueSeverity" AS ENUM ('ERROR', 'WARNING');

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT,
    "businessUnitId" TEXT,
    "workbookType" TEXT NOT NULL,
    "templateVersion" TEXT NOT NULL,
    "initiatedByUserId" TEXT NOT NULL,
    "status" "ImportJobStatus" NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "fileHash" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "createRows" INTEGER NOT NULL DEFAULT 0,
    "duplicateRows" INTEGER NOT NULL DEFAULT 0,
    "errorRows" INTEGER NOT NULL DEFAULT 0,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "warningCount" INTEGER NOT NULL DEFAULT 0,
    "previewPayload" JSONB,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_issues" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "importJobId" TEXT NOT NULL,
    "sheetName" TEXT,
    "rowNumber" INTEGER,
    "columnName" TEXT,
    "cellRef" TEXT,
    "severity" "ImportIssueSeverity" NOT NULL,
    "code" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "import_jobs_tenantId_createdAt_idx" ON "import_jobs"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "import_jobs_tenantId_propertyId_createdAt_idx" ON "import_jobs"("tenantId", "propertyId", "createdAt");

-- CreateIndex
CREATE INDEX "import_issues_tenantId_idx" ON "import_issues"("tenantId");

-- CreateIndex
CREATE INDEX "import_issues_importJobId_sheetName_rowNumber_idx" ON "import_issues"("importJobId", "sheetName", "rowNumber");

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey — CASCADE (not RESTRICT): a preview job is metadata about
-- an upload, not operational history, so it must never block
-- propertyService.deleteProperty (which already refuses to delete a
-- property with real history) and must not survive its property either.
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_issues" ADD CONSTRAINT "import_issues_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_issues" ADD CONSTRAINT "import_issues_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "import_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Row-level security — the same tenant_isolation pattern every RLS
-- migration since Phase 1.1 uses (FORCE, so it applies to the app_user
-- connection too; USING doubles as WITH CHECK, so a row can only be
-- inserted for the tenant set by withTenant). Property scope stays
-- application-layer (assertPropertyContextMatch), matching every other
-- property-scoped table in this schema.
ALTER TABLE "import_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "import_jobs" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "import_jobs" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "import_jobs" TO app_user;

ALTER TABLE "import_issues" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "import_issues" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "import_issues" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "import_issues" TO app_user;
