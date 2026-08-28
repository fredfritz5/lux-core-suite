-- Restaurant Business Unit Program, Phase 5 (kitchen station routing) —
-- purely additive: a new table, and nullable columns on two existing
-- tables. No backfill needed — every existing MenuItem/KitchenOrderItem
-- simply has no station assigned yet, which is exactly today's (pre-
-- Phase-5) behavior.

CREATE TABLE "kitchen_stations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kitchen_stations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "kitchen_stations_tenantId_propertyId_idx" ON "kitchen_stations"("tenantId", "propertyId");

ALTER TABLE "kitchen_stations" ADD CONSTRAINT "kitchen_stations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "kitchen_stations" ADD CONSTRAINT "kitchen_stations_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "kitchen_stations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "kitchen_stations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "kitchen_stations" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "kitchen_stations" TO app_user;

ALTER TABLE "menu_items" ADD COLUMN "stationId" TEXT;
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "kitchen_stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "kitchen_order_items" ADD COLUMN "stationId" TEXT;
ALTER TABLE "kitchen_order_items" ADD COLUMN "stationName" TEXT;
