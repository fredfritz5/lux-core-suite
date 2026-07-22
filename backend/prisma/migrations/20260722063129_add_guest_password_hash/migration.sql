-- AlterTable
ALTER TABLE "guests" ADD COLUMN     "passwordHash" TEXT;

-- AlterTable
ALTER TABLE "tenants" ALTER COLUMN "enabledFacilityTypes" DROP DEFAULT;
