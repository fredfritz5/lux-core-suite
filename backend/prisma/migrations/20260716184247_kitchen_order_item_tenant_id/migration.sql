/*
  Warnings:

  - Added the required column `tenantId` to the `kitchen_order_items` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "kitchen_order_items" ADD COLUMN     "tenantId" TEXT NOT NULL;

-- CreateIndex
CREATE INDEX "kitchen_order_items_tenantId_idx" ON "kitchen_order_items"("tenantId");
