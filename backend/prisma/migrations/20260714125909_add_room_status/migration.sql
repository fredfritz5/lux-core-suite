-- CreateEnum
CREATE TYPE "RoomStatus" AS ENUM ('DIRTY', 'CLEANING', 'INSPECTION', 'READY', 'OCCUPIED', 'OUT_OF_SERVICE');

-- AlterTable
ALTER TABLE "rooms" ADD COLUMN     "status" "RoomStatus" NOT NULL DEFAULT 'DIRTY';
