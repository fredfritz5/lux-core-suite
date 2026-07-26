-- CreateEnum
CREATE TYPE "GuestServiceCategory" AS ENUM ('HOUSEKEEPING', 'CONCIERGE');

-- CreateEnum
CREATE TYPE "GuestServiceRequestStatus" AS ENUM ('REQUESTED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "guest_service_requests" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "roomId" TEXT,
    "reservationId" TEXT,
    "guestId" TEXT NOT NULL,
    "category" "GuestServiceCategory" NOT NULL,
    "type" TEXT NOT NULL,
    "details" TEXT,
    "status" "GuestServiceRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "guest_service_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "guest_service_requests_tenantId_category_idx" ON "guest_service_requests"("tenantId", "category");

-- AddForeignKey
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "guests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

