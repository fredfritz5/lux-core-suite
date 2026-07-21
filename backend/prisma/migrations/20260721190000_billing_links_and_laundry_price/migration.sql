-- Direct links from kitchen orders/laundry requests to the specific stay
-- they belong to, so a checkout folio can query directly instead of
-- guessing from room + date range. Nullable, no backfill — existing rows
-- simply won't be attributable to a specific reservation, which is honest
-- (we don't actually know), not a gap to paper over.
ALTER TABLE "kitchen_orders" ADD COLUMN "reservationId" TEXT;
ALTER TABLE "kitchen_orders" ADD CONSTRAINT "kitchen_orders_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "laundry_requests" ADD COLUMN "reservationId" TEXT;
ALTER TABLE "laundry_requests" ADD CONSTRAINT "laundry_requests_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A flat price for the whole laundry request, entered by whoever logs it.
-- Nullable — existing rows were never priced, and a null price is
-- honestly excluded from a checkout bill total rather than treated as zero.
ALTER TABLE "laundry_requests" ADD COLUMN "price" DECIMAL(10,2);
