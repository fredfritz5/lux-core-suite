-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReservationSource" AS ENUM ('DIRECT', 'WALK_IN', 'EXTERNAL_CHANNEL');

-- CreateTable
CREATE TABLE "reservations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "guestName" TEXT NOT NULL,
    "checkIn" DATE NOT NULL,
    "checkOut" DATE NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'CONFIRMED',
    "source" "ReservationSource" NOT NULL DEFAULT 'DIRECT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reservations_tenantId_idx" ON "reservations"("tenantId");

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- btree_gist lets a plain equality column (roomId) participate in a GiST
-- index alongside a range type (daterange) in the same exclusion constraint.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- The actual double-booking guard: Postgres itself refuses to commit a
-- reservation whose (roomId, date range) overlaps an existing CONFIRMED
-- reservation for that same room. daterange() defaults to "[)" bounds
-- (check-in inclusive, check-out exclusive), so a new booking starting
-- exactly on another's check-out date is correctly NOT an overlap - same-day
-- turnover is allowed, matching how hotels actually operate.
-- The WHERE clause excludes CANCELLED reservations from the check, so
-- cancelling a booking frees the room for the same dates again.
ALTER TABLE "reservations" ADD CONSTRAINT no_overlapping_reservations
  EXCLUDE USING gist (
    "roomId" WITH =,
    daterange("checkIn", "checkOut") WITH &&
  )
  WHERE ("status" = 'CONFIRMED');

ALTER TABLE "reservations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reservations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "reservations"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));

GRANT SELECT, INSERT, UPDATE, DELETE ON "reservations" TO app_user;
