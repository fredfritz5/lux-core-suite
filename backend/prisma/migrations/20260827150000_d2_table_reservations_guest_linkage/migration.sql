-- Restaurant Business Unit Program, Phase 12 (table reservations, guest/
-- customer linkage) — purely additive: a new table with a real
-- double-booking-prevention exclusion constraint (same mechanism as
-- reservations/facility_bookings — see this file's own model comment in
-- schema.prisma), and two new nullable columns on kitchen_orders. No
-- backfill needed — every existing KitchenOrder simply has no guestId/
-- tableReservationId, exactly today's behavior (guestName alone).

CREATE TYPE "RestaurantTableReservationStatus" AS ENUM ('CONFIRMED', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

CREATE TABLE "restaurant_table_reservations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "guestId" TEXT,
    "guestName" TEXT NOT NULL,
    "phone" TEXT,
    "partySize" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" "RestaurantTableReservationStatus" NOT NULL DEFAULT 'CONFIRMED',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "restaurant_table_reservations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "restaurant_table_reservations_tenantId_propertyId_idx" ON "restaurant_table_reservations"("tenantId", "propertyId");
CREATE INDEX "restaurant_table_reservations_tableId_startsAt_idx" ON "restaurant_table_reservations"("tableId", "startsAt");

ALTER TABLE "restaurant_table_reservations" ADD CONSTRAINT "restaurant_table_reservations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "restaurant_table_reservations" ADD CONSTRAINT "restaurant_table_reservations_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "restaurant_table_reservations" ADD CONSTRAINT "restaurant_table_reservations_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "restaurant_tables"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "restaurant_table_reservations" ADD CONSTRAINT "restaurant_table_reservations_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Same mechanism as reservations' no_overlapping_reservations and
-- facility_bookings' no_overlapping_facility_bookings — Postgres refuses
-- to commit a table reservation whose time range overlaps an existing
-- CONFIRMED reservation for that same table. Cancelling (or completing/
-- no-showing) a reservation moves it out of CONFIRMED, freeing the slot.
ALTER TABLE "restaurant_table_reservations" ADD CONSTRAINT no_overlapping_table_reservations
  EXCLUDE USING gist (
    "tableId" WITH =,
    tsrange("startsAt", "endsAt") WITH &&
  )
  WHERE ("status" = 'CONFIRMED');

ALTER TABLE "restaurant_table_reservations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "restaurant_table_reservations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "restaurant_table_reservations" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "restaurant_table_reservations" TO app_user;

ALTER TABLE "kitchen_orders" ADD COLUMN "guestId" TEXT;
ALTER TABLE "kitchen_orders" ADD COLUMN "tableReservationId" TEXT;
ALTER TABLE "kitchen_orders" ADD CONSTRAINT "kitchen_orders_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "kitchen_orders" ADD CONSTRAINT "kitchen_orders_tableReservationId_fkey" FOREIGN KEY ("tableReservationId") REFERENCES "restaurant_table_reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
