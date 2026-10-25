-- Import-II — Accommodation import execution (confirm + persist).
--
-- Additive only: three new ImportJobStatus values, one new enum, three new
-- nullable columns on import_jobs, and one new table (import_row_results,
-- the per-row execution ledger and idempotency key). No existing column,
-- row, constraint or policy is changed. Hand-written (not a raw
-- `prisma migrate diff`) so the unrelated pre-existing FK/index-name drift
-- documented since Import-I is not swept in.

-- AlterEnum (new values are not used inside this migration)
ALTER TYPE "ImportJobStatus" ADD VALUE IF NOT EXISTS 'IMPORTING';
ALTER TYPE "ImportJobStatus" ADD VALUE IF NOT EXISTS 'COMPLETED';
ALTER TYPE "ImportJobStatus" ADD VALUE IF NOT EXISTS 'COMPLETED_WITH_ERRORS';

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'SKIPPED_DUPLICATE', 'FAILED', 'EXCLUDED');

-- AlterTable
ALTER TABLE "import_jobs"
  ADD COLUMN "confirmedByUserId" TEXT,
  ADD COLUMN "confirmedAt" TIMESTAMP(3),
  ADD COLUMN "completedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "import_row_results" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "importJobId" TEXT NOT NULL,
    "sheetId" TEXT NOT NULL,
    "sheetName" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "targetEntity" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" "ImportRowStatus" NOT NULL DEFAULT 'PENDING',
    "createdRecordId" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "import_row_results_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "import_row_results_importJobId_sheetId_rowNumber_key" ON "import_row_results"("importJobId", "sheetId", "rowNumber");
CREATE INDEX "import_row_results_tenantId_idx" ON "import_row_results"("tenantId");
CREATE INDEX "import_row_results_importJobId_status_idx" ON "import_row_results"("importJobId", "status");

-- AddForeignKey
ALTER TABLE "import_row_results" ADD CONSTRAINT "import_row_results_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "import_row_results" ADD CONSTRAINT "import_row_results_importJobId_fkey" FOREIGN KEY ("importJobId") REFERENCES "import_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant isolation: the same FORCE RLS + tenant_isolation policy as every
-- tenant table since Phase 1.1, so isolation is a database guarantee.
ALTER TABLE "import_row_results" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "import_row_results" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "import_row_results" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "import_row_results" TO app_user;
