-- Phase 5 (inventory: stock counts, transfers, equipment, 2026-08-31) —
-- three new, independent tables. Nothing destructive.

CREATE TYPE "StockCountStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'CANCELLED');
CREATE TYPE "InventoryTransferStatus" AS ENUM ('REQUESTED', 'ACCEPTED', 'REJECTED', 'ISSUED', 'RECEIVED', 'CANCELLED');
CREATE TYPE "EquipmentStatus" AS ENUM ('OPERATIONAL', 'UNDER_MAINTENANCE', 'OUT_OF_SERVICE', 'RETIRED');

CREATE TABLE "stock_counts" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "businessUnitId" TEXT,
  "status" "StockCountStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "countedByStaffId" TEXT,
  "notes" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_counts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "stock_counts_tenantId_propertyId_businessUnitId_idx" ON "stock_counts"("tenantId", "propertyId", "businessUnitId");
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_countedByStaffId_fkey" FOREIGN KEY ("countedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "stock_count_lines" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "stockCountId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "expectedQuantity" DECIMAL(10,2) NOT NULL,
  "actualQuantity" DECIMAL(10,2),
  "variance" DECIMAL(10,2),
  "varianceReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_count_lines_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "stock_count_lines_stockCountId_itemId_key" ON "stock_count_lines"("stockCountId", "itemId");
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_stockCountId_fkey" FOREIGN KEY ("stockCountId") REFERENCES "stock_counts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_count_lines" ADD CONSTRAINT "stock_count_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "inventory_transfers" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "fromBusinessUnitId" TEXT NOT NULL,
  "toBusinessUnitId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "toItemId" TEXT,
  "quantity" DECIMAL(10,2) NOT NULL,
  "status" "InventoryTransferStatus" NOT NULL DEFAULT 'REQUESTED',
  "requestedByStaffId" TEXT,
  "respondedByStaffId" TEXT,
  "notes" TEXT,
  "respondedAt" TIMESTAMP(3),
  "issuedAt" TIMESTAMP(3),
  "receivedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_transfers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "inventory_transfers_tenantId_propertyId_idx" ON "inventory_transfers"("tenantId", "propertyId");
ALTER TABLE "inventory_transfers" ADD CONSTRAINT "inventory_transfers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_transfers" ADD CONSTRAINT "inventory_transfers_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_transfers" ADD CONSTRAINT "inventory_transfers_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "inventory_transfers" ADD CONSTRAINT "inventory_transfers_toItemId_fkey" FOREIGN KEY ("toItemId") REFERENCES "inventory_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inventory_transfers" ADD CONSTRAINT "inventory_transfers_requestedByStaffId_fkey" FOREIGN KEY ("requestedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inventory_transfers" ADD CONSTRAINT "inventory_transfers_respondedByStaffId_fkey" FOREIGN KEY ("respondedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "equipment" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "businessUnitId" TEXT,
  "name" TEXT NOT NULL,
  "category" TEXT,
  "serialNumber" TEXT,
  "purchaseDate" TIMESTAMP(3),
  "purchaseCost" DECIMAL(10,2),
  "status" "EquipmentStatus" NOT NULL DEFAULT 'OPERATIONAL',
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "equipment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "equipment_tenantId_propertyId_businessUnitId_idx" ON "equipment"("tenantId", "propertyId", "businessUnitId");
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
