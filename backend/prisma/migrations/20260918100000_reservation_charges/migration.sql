CREATE TABLE "reservation_charges" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "addedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reservation_charges_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "reservation_charges_tenantId_idx" ON "reservation_charges"("tenantId");
CREATE INDEX "reservation_charges_reservationId_idx" ON "reservation_charges"("reservationId");

ALTER TABLE "reservation_charges" ADD CONSTRAINT "reservation_charges_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "reservation_charges" ADD CONSTRAINT "reservation_charges_addedByStaffId_fkey" FOREIGN KEY ("addedByStaffId") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "reservation_charges" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "reservation_charges" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "reservation_charges" USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "reservation_charges" TO app_user;
