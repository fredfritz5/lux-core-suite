-- Phase D3, step 2 of the sequence: enforce NOT NULL on payments.propertyId
-- and payments.businessUnitId now that
-- scripts/backfillPaymentPropertyAndBusinessUnit.ts has been run and
-- verified (11 rows across 4 tenants, 0 remaining NULL) — same
-- discipline as 20260825130000_business_units_property_required_and_rls.
--
-- RLS is not touched here: "payments" already had a tenant_isolation
-- policy from its original creation migration, same discovery as D2's
-- Business Unit tables — RLS in this schema has always been tenant-only,
-- applied at table-creation time, so there is nothing to add.

ALTER TABLE "payments" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "payments" ALTER COLUMN "businessUnitId" SET NOT NULL;
