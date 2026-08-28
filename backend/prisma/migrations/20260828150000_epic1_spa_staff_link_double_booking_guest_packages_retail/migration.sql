-- EPIC 1 gap-closure — Spa & Wellness. Mirrors the same discipline used
-- for Restaurant/Bar/Coffee Shop's own gap-closure migrations.
--
-- 1. spa_therapists gains staffId — links the display/scheduling record
--    to the real workforce entity (Staff), previously completely
--    disconnected (no employee number, shift, attendance, leave).
-- 2. spa_appointments gains guestId (real customer identity), endsAt
--    (real stored end time — required for double-booking prevention),
--    specialRequests (distinct from staff-facing notes), and
--    voidedAt/voidedByStaffId/voidReason (reversal after payment,
--    distinct from CANCELLED before payment).
-- 3. SpaAppointmentStatus gains CONFIRMED and CHECKED_IN.
-- 4. Double-booking prevention: the same EXCLUDE USING gist mechanism
--    already used for restaurant_table_reservations, applied per
--    therapistId and per roomId (both optional, so each constraint is
--    scoped WHERE the column is not null), excluding CANCELLED/NO_SHOW
--    (those free the slot).
-- 5. spa_package_purchases / spa_retail_sales — two new, real sellable
--    transaction types alongside the appointment itself (a package
--    bought once and redeemed later; a retail product sale that
--    decrements the shared Inventory ledger).
-- 6. InventoryDepartment gains SPA — spa retail sales previously had no
--    correct department value to tag movements with.

-- 1. Therapist -> Staff link
ALTER TABLE "spa_therapists" ADD COLUMN "staffId" TEXT;
CREATE UNIQUE INDEX "spa_therapists_staffId_key" ON "spa_therapists"("staffId");
ALTER TABLE "spa_therapists" ADD CONSTRAINT "spa_therapists_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 2. Appointment fields
ALTER TABLE "spa_appointments" ADD COLUMN "guestId" TEXT;
ALTER TABLE "spa_appointments" ADD COLUMN "specialRequests" TEXT;
ALTER TABLE "spa_appointments" ADD COLUMN "voidedAt" TIMESTAMP(3);
ALTER TABLE "spa_appointments" ADD COLUMN "voidedByStaffId" TEXT;
ALTER TABLE "spa_appointments" ADD COLUMN "voidReason" TEXT;

ALTER TABLE "spa_appointments" ADD COLUMN "endsAt" TIMESTAMP(3);
UPDATE "spa_appointments" sa
  SET "endsAt" = sa."startTime" + (st."durationMinutes" * INTERVAL '1 minute')
  FROM "spa_treatments" st
  WHERE st.id = sa."treatmentId" AND sa."endsAt" IS NULL;
ALTER TABLE "spa_appointments" ALTER COLUMN "endsAt" SET NOT NULL;

ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "spa_appointments" ADD CONSTRAINT "spa_appointments_voidedByStaffId_fkey" FOREIGN KEY ("voidedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "spa_appointments_therapistId_startTime_idx" ON "spa_appointments"("therapistId", "startTime");
CREATE INDEX "spa_appointments_roomId_startTime_idx" ON "spa_appointments"("roomId", "startTime");

-- 3. New statuses
ALTER TYPE "SpaAppointmentStatus" ADD VALUE 'CONFIRMED';
ALTER TYPE "SpaAppointmentStatus" ADD VALUE 'CHECKED_IN';

-- 6. Inventory department for spa retail
ALTER TYPE "InventoryDepartment" ADD VALUE 'SPA';

-- 4. Double-booking prevention — same mechanism as
-- no_overlapping_table_reservations. Excludes CANCELLED/NO_SHOW (those
-- free the slot); therapistId/roomId are both optional, so each
-- constraint only applies to rows where that column is actually set.
ALTER TABLE "spa_appointments" ADD CONSTRAINT no_overlapping_therapist_appointments
  EXCLUDE USING gist (
    "therapistId" WITH =,
    tsrange("startTime", "endsAt") WITH &&
  )
  WHERE ("therapistId" IS NOT NULL AND "status" NOT IN ('CANCELLED', 'NO_SHOW'));

ALTER TABLE "spa_appointments" ADD CONSTRAINT no_overlapping_room_appointments
  EXCLUDE USING gist (
    "roomId" WITH =,
    tsrange("startTime", "endsAt") WITH &&
  )
  WHERE ("roomId" IS NOT NULL AND "status" NOT IN ('CANCELLED', 'NO_SHOW'));

-- 5. Package purchases and retail sales
CREATE TABLE "spa_package_purchases" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "guestName" TEXT,
    "guestId" TEXT,
    "staffId" TEXT,
    "redemptionsRemaining" INTEGER NOT NULL,
    "purchasedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "spa_package_purchases_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "spa_package_purchases_tenantId_propertyId_idx" ON "spa_package_purchases"("tenantId", "propertyId");
ALTER TABLE "spa_package_purchases" ADD CONSTRAINT "spa_package_purchases_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_package_purchases" ADD CONSTRAINT "spa_package_purchases_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_package_purchases" ADD CONSTRAINT "spa_package_purchases_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "spa_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_package_purchases" ADD CONSTRAINT "spa_package_purchases_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "spa_package_purchases" ADD CONSTRAINT "spa_package_purchases_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "spa_package_purchases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_package_purchases" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_package_purchases" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_package_purchases" TO app_user;

CREATE TABLE "spa_retail_sales" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL,
    "unitPrice" DECIMAL(10,2) NOT NULL,
    "guestName" TEXT,
    "guestId" TEXT,
    "staffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spa_retail_sales_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "spa_retail_sales_tenantId_propertyId_idx" ON "spa_retail_sales"("tenantId", "propertyId");
ALTER TABLE "spa_retail_sales" ADD CONSTRAINT "spa_retail_sales_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_retail_sales" ADD CONSTRAINT "spa_retail_sales_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_retail_sales" ADD CONSTRAINT "spa_retail_sales_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "spa_retail_sales" ADD CONSTRAINT "spa_retail_sales_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "spa_retail_sales" ADD CONSTRAINT "spa_retail_sales_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "spa_retail_sales" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "spa_retail_sales" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "spa_retail_sales" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "spa_retail_sales" TO app_user;
