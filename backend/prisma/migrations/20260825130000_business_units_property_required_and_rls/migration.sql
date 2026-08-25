-- Phase D2, step 2 of the sequence: NOT NULL enforcement, run only
-- after scripts/backfillBusinessUnitProperties.ts verified zero
-- remaining NULL propertyId rows across all 44 tables (confirmed: 44/44
-- tables, 0 nulls, row counts matching the pre-flight audit exactly —
-- see the D2 final report).
--
-- Correction from the first attempt at this migration: it originally
-- also tried to ENABLE/FORCE ROW LEVEL SECURITY + CREATE POLICY
-- tenant_isolation on all 44 tables, on the assumption (wrong — see the
-- D2 report's note on this) that these tables had no RLS yet. They do:
-- every one of these 44 tables already got a tenant_isolation policy at
-- CREATE TABLE time, back in each Business Unit's original migration
-- (e.g. 20260809100000_restaurant_core) — RLS in this schema has always
-- been about tenant isolation, independent of whether a table happens
-- to also carry a propertyId. Re-running CREATE POLICY on an existing
-- policy of the same name fails (42710), which is exactly what
-- happened and rolled the whole transaction back cleanly — nothing
-- else in this migration touched the database, confirmed via psql
-- before writing this corrected version. Property-level isolation
-- itself is still application-layer (D1's attachPropertyContext /
-- assertPropertyContextMatch, now wired into these units' routes too),
-- matching every other property-scoped table already in this schema —
-- this migration doesn't need to (and doesn't) introduce anything new
-- on the RLS side, only the NOT NULL constraint.
ALTER TABLE "restaurant_dining_areas" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "restaurant_tables" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "restaurant_menu_categories" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "restaurant_menu_items" ALTER COLUMN "propertyId" SET NOT NULL;

ALTER TABLE "spa_treatment_categories" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "spa_treatments" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "spa_treatment_rooms" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "spa_therapists" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "spa_therapist_availability" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "spa_packages" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "spa_package_items" ALTER COLUMN "propertyId" SET NOT NULL;

ALTER TABLE "gym_membership_plans" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "gym_members" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "gym_trainers" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "gym_fitness_areas" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "gym_equipment" ALTER COLUMN "propertyId" SET NOT NULL;

ALTER TABLE "conference_venues" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "conference_seating_configurations" ALTER COLUMN "propertyId" SET NOT NULL;

ALTER TABLE "coffee_shop_counters" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "coffee_shop_seating_areas" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "coffee_shop_menu_categories" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "coffee_shop_menu_items" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "coffee_shop_modifier_groups" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "coffee_shop_modifiers" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "coffee_shop_menu_item_modifier_groups" ALTER COLUMN "propertyId" SET NOT NULL;

ALTER TABLE "bar_areas" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "bar_tables" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "bar_seats" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "bar_drink_categories" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "bar_drinks" ALTER COLUMN "propertyId" SET NOT NULL;

ALTER TABLE "laundry_service_categories" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "laundry_services" ALTER COLUMN "propertyId" SET NOT NULL;

ALTER TABLE "pool_areas" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "pool_activity_categories" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "pool_activities" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "pool_instructors" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "pool_cabanas" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "pool_loungers" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "pool_equipment_items" ALTER COLUMN "propertyId" SET NOT NULL;

ALTER TABLE "vehicles" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "drivers" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "transfer_service_categories" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "transfer_locations" ALTER COLUMN "propertyId" SET NOT NULL;
ALTER TABLE "transfer_services" ALTER COLUMN "propertyId" SET NOT NULL;
