-- AlterEnum
ALTER TYPE "MediaCategory" ADD VALUE 'MENU_ITEM';

-- AlterTable
ALTER TABLE "menu_items" ADD COLUMN "shortDescription" TEXT;
ALTER TABLE "menu_items" ADD COLUMN "description" TEXT;
ALTER TABLE "menu_items" ADD COLUMN "prepTimeMinutes" INTEGER;
