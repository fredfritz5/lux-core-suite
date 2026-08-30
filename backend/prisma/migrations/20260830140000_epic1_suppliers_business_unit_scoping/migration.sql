-- EPIC1 gap-closure (user feedback, 2026-08-30) — per-Business-Unit
-- Suppliers pages need to know which unit a vendor was added from.
-- Nullable, no FK, same free-string pattern as
-- Expense/PurchaseOrder.businessUnitId.

ALTER TABLE "suppliers" ADD COLUMN "businessUnitId" TEXT;
