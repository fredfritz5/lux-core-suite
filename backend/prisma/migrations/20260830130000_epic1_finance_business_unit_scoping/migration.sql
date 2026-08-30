-- EPIC1 gap-closure (user feedback, 2026-08-30) — per-Business-Unit
-- Finance pages need to filter expenses and purchase orders by which BU
-- they belong to. Nullable, no FK, same free-string pattern as
-- InventoryItem.businessUnitId: existing rows stay NULL (visible only on
-- the tenant-wide Finance/Suppliers rollup), new rows raised from a BU's
-- own Finance page carry its id.

ALTER TABLE "purchase_orders" ADD COLUMN "businessUnitId" TEXT;

ALTER TABLE "expenses" ADD COLUMN "businessUnitId" TEXT;
