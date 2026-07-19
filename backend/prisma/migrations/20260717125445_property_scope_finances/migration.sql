-- Property-level data isolation for finances: until now Expense and
-- PurchaseOrder had no propertyId at all, so a tenant with more than one
-- property had no way to tell which property an expense/purchase belonged
-- to. Adding nullable first, backfilling from each row's tenant's own
-- earliest property (the only reasonable default for pre-existing rows,
-- since there's no other record of which property they meant), then
-- enforcing NOT NULL.

ALTER TABLE "expenses" ADD COLUMN "propertyId" TEXT;
ALTER TABLE "purchase_orders" ADD COLUMN "propertyId" TEXT;

UPDATE "expenses" e
SET "propertyId" = (
  SELECT p.id FROM "properties" p WHERE p."tenantId" = e."tenantId" ORDER BY p."createdAt" ASC LIMIT 1
)
WHERE e."propertyId" IS NULL;

UPDATE "purchase_orders" po
SET "propertyId" = (
  SELECT p.id FROM "properties" p WHERE p."tenantId" = po."tenantId" ORDER BY p."createdAt" ASC LIMIT 1
)
WHERE po."propertyId" IS NULL;

ALTER TABLE "expenses" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "purchase_orders" ALTER COLUMN "propertyId" SET NOT NULL;

ALTER TABLE "expenses" ADD CONSTRAINT "expenses_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
