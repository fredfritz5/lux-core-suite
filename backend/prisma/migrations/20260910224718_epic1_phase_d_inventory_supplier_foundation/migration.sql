-- Phase D-inventory (business-unit inventory/supplier/purchasing
-- architecture, 2026-09) — additive-only foundation. Hand-stripped from
-- the raw `prisma migrate diff` output, which also carried ~150 lines
-- of unrelated pre-existing FK drift (bar/coffee-shop/gym/pool/spa/
-- transfer/kitchen tables) — none of that rides along here, matching
-- this project's standing rule for this schema.

-- AlterTable
ALTER TABLE "equipment" ADD COLUMN     "lastMaintenanceAt" TIMESTAMP(3),
ADD COLUMN     "maintenanceIntervalDays" INTEGER,
ADD COLUMN     "nextMaintenanceDueAt" TIMESTAMP(3),
ADD COLUMN     "warrantyExpiresAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "gym_equipment" ADD COLUMN     "equipmentId" TEXT;

-- AlterTable
ALTER TABLE "inventory_items" ADD COLUMN     "unitCost" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "inventory_movements" ADD COLUMN     "unitCostAtMovement" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "maintenance_tasks" ADD COLUMN     "equipmentId" TEXT;

-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN     "expenseId" TEXT,
ADD COLUMN     "requestedByStaffId" TEXT;

-- CreateTable
CREATE TABLE "supplier_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "supplierSku" TEXT,
    "unitCost" DECIMAL(10,2),
    "leadTimeDays" INTEGER,
    "isPreferred" BOOLEAN NOT NULL DEFAULT false,
    "lastPurchasedAt" TIMESTAMP(3),
    "lastPurchasePrice" DECIMAL(10,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_lines" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "quantityOrdered" DECIMAL(10,2) NOT NULL,
    "quantityReceived" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(10,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spa_treatment_consumptions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "spaAppointmentId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "inventoryItemName" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "quantity" DECIMAL(10,3) NOT NULL,
    "reversedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_treatment_consumptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_items_tenantId_inventoryItemId_idx" ON "supplier_items"("tenantId", "inventoryItemId");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_items_supplierId_inventoryItemId_key" ON "supplier_items"("supplierId", "inventoryItemId");

-- CreateIndex
CREATE INDEX "purchase_order_lines_tenantId_idx" ON "purchase_order_lines"("tenantId");

-- CreateIndex
CREATE INDEX "purchase_order_lines_purchaseOrderId_idx" ON "purchase_order_lines"("purchaseOrderId");

-- CreateIndex
CREATE INDEX "spa_treatment_consumptions_tenantId_idx" ON "spa_treatment_consumptions"("tenantId");

-- CreateIndex
CREATE INDEX "spa_treatment_consumptions_spaAppointmentId_idx" ON "spa_treatment_consumptions"("spaAppointmentId");

-- CreateIndex
CREATE INDEX "maintenance_tasks_equipmentId_idx" ON "maintenance_tasks"("equipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_expenseId_key" ON "purchase_orders"("expenseId");

-- AddForeignKey
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_items" ADD CONSTRAINT "supplier_items_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_items" ADD CONSTRAINT "supplier_items_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_items" ADD CONSTRAINT "supplier_items_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_requestedByStaffId_fkey" FOREIGN KEY ("requestedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "purchase_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spa_treatment_consumptions" ADD CONSTRAINT "spa_treatment_consumptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spa_treatment_consumptions" ADD CONSTRAINT "spa_treatment_consumptions_spaAppointmentId_fkey" FOREIGN KEY ("spaAppointmentId") REFERENCES "spa_appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spa_treatment_consumptions" ADD CONSTRAINT "spa_treatment_consumptions_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gym_equipment" ADD CONSTRAINT "gym_equipment_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "equipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
