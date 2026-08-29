-- EPIC 1 gap-closure — Laundry Services, full rework per explicit user
-- instruction: build the real order model on the properly-registered
-- `laundry_services` Business Unit (the only one that's actually
-- entitlement/subscription-gated); the old, ungated `laundry` module
-- (LaundryRequest/LaundryStatus) is retired from reachability — its
-- table and historical rows are left untouched, no data migrated.
--
-- LaundryOrder/LaundryOrderItem: a real production workflow (REQUESTED
-- is the guest-facing request phase; RECEIVED onward is the real
-- multi-stage pipeline the brief calls for), room-charge support
-- (roomId->reservationId auto-resolve + pay-guard, same mechanism as
-- Kitchen/Bar/Coffee Shop/Transportation), and M-Pesa (cart-shaped BU,
-- same precedent as Kitchen/Bar/Coffee Shop/Pool).

CREATE TYPE "LaundryOrderStatus" AS ENUM (
  'REQUESTED', 'RECEIVED', 'INSPECTION', 'SORTING', 'WASHING', 'DRYING',
  'IRONING', 'FOLDING', 'QUALITY_CHECK', 'READY', 'COLLECTED', 'DELIVERED', 'CANCELLED'
);

CREATE TABLE "laundry_orders" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "guestName" TEXT,
    "guestId" TEXT,
    "roomId" TEXT,
    "reservationId" TEXT,
    "staffId" TEXT,
    "status" "LaundryOrderStatus" NOT NULL DEFAULT 'REQUESTED',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "laundry_orders_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "laundry_orders_tenantId_propertyId_idx" ON "laundry_orders"("tenantId", "propertyId");
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "laundry_orders" ADD CONSTRAINT "laundry_orders_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "laundry_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "laundry_orders" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "laundry_orders" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "laundry_orders" TO app_user;

CREATE TABLE "laundry_order_items" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "laundryOrderId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPrice" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "laundry_order_items_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "laundry_order_items_tenantId_idx" ON "laundry_order_items"("tenantId");
ALTER TABLE "laundry_order_items" ADD CONSTRAINT "laundry_order_items_laundryOrderId_fkey" FOREIGN KEY ("laundryOrderId") REFERENCES "laundry_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "laundry_order_items" ADD CONSTRAINT "laundry_order_items_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "laundry_services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "laundry_order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "laundry_order_items" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "laundry_order_items" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "laundry_order_items" TO app_user;
