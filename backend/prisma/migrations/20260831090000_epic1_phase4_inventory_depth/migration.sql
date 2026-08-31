-- Phase 4 (inventory depth, 2026-08-31) — unit-of-measure conversion,
-- opt-in batch/expiry tracking, expanded movement-type taxonomy with
-- before/after balance snapshot, duplicate-prevention, and 3 new
-- InventoryDepartment values. Verified against real data first: zero
-- existing (propertyId, businessUnitId, name) duplicates in
-- inventory_items, so the new unique constraint applies cleanly.

-- Expand InventoryMovementType
ALTER TYPE "InventoryMovementType" ADD VALUE 'PURCHASE_RETURN';
ALTER TYPE "InventoryMovementType" ADD VALUE 'SPOILAGE';
ALTER TYPE "InventoryMovementType" ADD VALUE 'EXPIRY';
ALTER TYPE "InventoryMovementType" ADD VALUE 'DAMAGE';
ALTER TYPE "InventoryMovementType" ADD VALUE 'BREAKAGE';
ALTER TYPE "InventoryMovementType" ADD VALUE 'COMPLIMENTARY_USE';
ALTER TYPE "InventoryMovementType" ADD VALUE 'TRANSFER_IN';
ALTER TYPE "InventoryMovementType" ADD VALUE 'TRANSFER_OUT';
ALTER TYPE "InventoryMovementType" ADD VALUE 'RETURN_TO_SUPPLIER';
ALTER TYPE "InventoryMovementType" ADD VALUE 'LOSS';
ALTER TYPE "InventoryMovementType" ADD VALUE 'THEFT';
ALTER TYPE "InventoryMovementType" ADD VALUE 'RECLASSIFICATION';
ALTER TYPE "InventoryMovementType" ADD VALUE 'STOCK_COUNT';

-- Expand InventoryDepartment
ALTER TYPE "InventoryDepartment" ADD VALUE 'CONFERENCE_EVENTS';
ALTER TYPE "InventoryDepartment" ADD VALUE 'POOL_RECREATION';
ALTER TYPE "InventoryDepartment" ADD VALUE 'TRANSPORTATION';

-- InventoryItem: unit conversion + batch-tracking flag + duplicate-prevention
ALTER TABLE "inventory_items" ADD COLUMN "purchaseUnit" TEXT;
ALTER TABLE "inventory_items" ADD COLUMN "unitsPerPurchase" DECIMAL(10,2);
ALTER TABLE "inventory_items" ADD COLUMN "trackBatches" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_tenantId_propertyId_businessUnitId_name_key"
  UNIQUE ("tenantId", "propertyId", "businessUnitId", "name");

-- InventoryBatch (new table)
CREATE TABLE "inventory_batches" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "batchNumber" TEXT,
  "supplierId" TEXT,
  "receivedDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiryDate" TIMESTAMP(3),
  "quantityReceived" DECIMAL(10,2) NOT NULL,
  "quantityRemaining" DECIMAL(10,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_batches_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "inventory_batches_tenantId_itemId_expiryDate_idx" ON "inventory_batches"("tenantId", "itemId", "expiryDate");
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- InventoryMovement: batch link + before/after snapshot + Staff attribution
ALTER TABLE "inventory_movements" ADD COLUMN "batchId" TEXT;
ALTER TABLE "inventory_movements" ADD COLUMN "previousQuantity" DECIMAL(10,2);
ALTER TABLE "inventory_movements" ADD COLUMN "newQuantity" DECIMAL(10,2);
ALTER TABLE "inventory_movements" ADD COLUMN "recordedByStaffId" TEXT;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "inventory_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_recordedByStaffId_fkey" FOREIGN KEY ("recordedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
