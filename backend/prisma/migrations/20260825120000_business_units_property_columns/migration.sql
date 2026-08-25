-- Phase D2, step 1 of the sequence: additive only. Every one of the 44
-- operational/catalog tables across the 9 non-Accommodation Business
-- Units gets a nullable propertyId + FK + compound index. Nothing is
-- required yet, nothing is backfilled yet, no RLS yet — those are
-- separate migrations/scripts run only after this lands and the
-- backfill script (scripts/backfillBusinessUnitProperties.ts) has been
-- verified against real row counts. See the D2 pre-flight audit for why
-- this has to be staged this way: some existing tenants have Business
-- Unit data with zero Properties, so propertyId cannot be NOT NULL until
-- those tenants have a Property to point at.
--
-- Each table already has a "{table}_tenantId_idx" index from when it was
-- first created; that's replaced with a compound "(tenantId, propertyId)"
-- index (a superset — still serves tenantId-only queries via the leading
-- column) rather than keeping both, matching the more recent convention
-- established by staff_shifts/staff_activity_logs.

-- Restaurant
ALTER TABLE "restaurant_dining_areas" ADD COLUMN "propertyId" TEXT;
DROP INDEX "restaurant_dining_areas_tenantId_idx";
CREATE INDEX "restaurant_dining_areas_tenantId_propertyId_idx" ON "restaurant_dining_areas"("tenantId", "propertyId");
ALTER TABLE "restaurant_dining_areas" ADD CONSTRAINT "restaurant_dining_areas_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "restaurant_tables" ADD COLUMN "propertyId" TEXT;
DROP INDEX "restaurant_tables_tenantId_idx";
CREATE INDEX "restaurant_tables_tenantId_propertyId_idx" ON "restaurant_tables"("tenantId", "propertyId");
ALTER TABLE "restaurant_tables" ADD CONSTRAINT "restaurant_tables_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "restaurant_menu_categories" ADD COLUMN "propertyId" TEXT;
DROP INDEX "restaurant_menu_categories_tenantId_idx";
CREATE INDEX "restaurant_menu_categories_tenantId_propertyId_idx" ON "restaurant_menu_categories"("tenantId", "propertyId");
ALTER TABLE "restaurant_menu_categories" ADD CONSTRAINT "restaurant_menu_categories_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "restaurant_menu_items" ADD COLUMN "propertyId" TEXT;
DROP INDEX "restaurant_menu_items_tenantId_idx";
CREATE INDEX "restaurant_menu_items_tenantId_propertyId_idx" ON "restaurant_menu_items"("tenantId", "propertyId");
ALTER TABLE "restaurant_menu_items" ADD CONSTRAINT "restaurant_menu_items_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Spa & Wellness
ALTER TABLE "spa_treatment_categories" ADD COLUMN "propertyId" TEXT;
DROP INDEX "spa_treatment_categories_tenantId_idx";
CREATE INDEX "spa_treatment_categories_tenantId_propertyId_idx" ON "spa_treatment_categories"("tenantId", "propertyId");
ALTER TABLE "spa_treatment_categories" ADD CONSTRAINT "spa_treatment_categories_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "spa_treatments" ADD COLUMN "propertyId" TEXT;
DROP INDEX "spa_treatments_tenantId_idx";
CREATE INDEX "spa_treatments_tenantId_propertyId_idx" ON "spa_treatments"("tenantId", "propertyId");
ALTER TABLE "spa_treatments" ADD CONSTRAINT "spa_treatments_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "spa_treatment_rooms" ADD COLUMN "propertyId" TEXT;
DROP INDEX "spa_treatment_rooms_tenantId_idx";
CREATE INDEX "spa_treatment_rooms_tenantId_propertyId_idx" ON "spa_treatment_rooms"("tenantId", "propertyId");
ALTER TABLE "spa_treatment_rooms" ADD CONSTRAINT "spa_treatment_rooms_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "spa_therapists" ADD COLUMN "propertyId" TEXT;
DROP INDEX "spa_therapists_tenantId_idx";
CREATE INDEX "spa_therapists_tenantId_propertyId_idx" ON "spa_therapists"("tenantId", "propertyId");
ALTER TABLE "spa_therapists" ADD CONSTRAINT "spa_therapists_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "spa_therapist_availability" ADD COLUMN "propertyId" TEXT;
DROP INDEX "spa_therapist_availability_tenantId_idx";
CREATE INDEX "spa_therapist_availability_tenantId_propertyId_idx" ON "spa_therapist_availability"("tenantId", "propertyId");
ALTER TABLE "spa_therapist_availability" ADD CONSTRAINT "spa_therapist_availability_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "spa_packages" ADD COLUMN "propertyId" TEXT;
DROP INDEX "spa_packages_tenantId_idx";
CREATE INDEX "spa_packages_tenantId_propertyId_idx" ON "spa_packages"("tenantId", "propertyId");
ALTER TABLE "spa_packages" ADD CONSTRAINT "spa_packages_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "spa_package_items" ADD COLUMN "propertyId" TEXT;
DROP INDEX "spa_package_items_tenantId_idx";
CREATE INDEX "spa_package_items_tenantId_propertyId_idx" ON "spa_package_items"("tenantId", "propertyId");
ALTER TABLE "spa_package_items" ADD CONSTRAINT "spa_package_items_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Gym & Fitness
ALTER TABLE "gym_membership_plans" ADD COLUMN "propertyId" TEXT;
DROP INDEX "gym_membership_plans_tenantId_idx";
CREATE INDEX "gym_membership_plans_tenantId_propertyId_idx" ON "gym_membership_plans"("tenantId", "propertyId");
ALTER TABLE "gym_membership_plans" ADD CONSTRAINT "gym_membership_plans_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "gym_members" ADD COLUMN "propertyId" TEXT;
DROP INDEX "gym_members_tenantId_idx";
CREATE INDEX "gym_members_tenantId_propertyId_idx" ON "gym_members"("tenantId", "propertyId");
ALTER TABLE "gym_members" ADD CONSTRAINT "gym_members_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "gym_trainers" ADD COLUMN "propertyId" TEXT;
DROP INDEX "gym_trainers_tenantId_idx";
CREATE INDEX "gym_trainers_tenantId_propertyId_idx" ON "gym_trainers"("tenantId", "propertyId");
ALTER TABLE "gym_trainers" ADD CONSTRAINT "gym_trainers_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "gym_fitness_areas" ADD COLUMN "propertyId" TEXT;
DROP INDEX "gym_fitness_areas_tenantId_idx";
CREATE INDEX "gym_fitness_areas_tenantId_propertyId_idx" ON "gym_fitness_areas"("tenantId", "propertyId");
ALTER TABLE "gym_fitness_areas" ADD CONSTRAINT "gym_fitness_areas_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "gym_equipment" ADD COLUMN "propertyId" TEXT;
DROP INDEX "gym_equipment_tenantId_idx";
CREATE INDEX "gym_equipment_tenantId_propertyId_idx" ON "gym_equipment"("tenantId", "propertyId");
ALTER TABLE "gym_equipment" ADD CONSTRAINT "gym_equipment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Conference & Events
ALTER TABLE "conference_venues" ADD COLUMN "propertyId" TEXT;
DROP INDEX "conference_venues_tenantId_idx";
CREATE INDEX "conference_venues_tenantId_propertyId_idx" ON "conference_venues"("tenantId", "propertyId");
ALTER TABLE "conference_venues" ADD CONSTRAINT "conference_venues_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "conference_seating_configurations" ADD COLUMN "propertyId" TEXT;
DROP INDEX "conference_seating_configurations_tenantId_idx";
CREATE INDEX "conference_seating_configurations_tenantId_propertyId_idx" ON "conference_seating_configurations"("tenantId", "propertyId");
ALTER TABLE "conference_seating_configurations" ADD CONSTRAINT "conference_seating_configurations_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Coffee Shop / Cafeteria
ALTER TABLE "coffee_shop_counters" ADD COLUMN "propertyId" TEXT;
DROP INDEX "coffee_shop_counters_tenantId_idx";
CREATE INDEX "coffee_shop_counters_tenantId_propertyId_idx" ON "coffee_shop_counters"("tenantId", "propertyId");
ALTER TABLE "coffee_shop_counters" ADD CONSTRAINT "coffee_shop_counters_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_seating_areas" ADD COLUMN "propertyId" TEXT;
DROP INDEX "coffee_shop_seating_areas_tenantId_idx";
CREATE INDEX "coffee_shop_seating_areas_tenantId_propertyId_idx" ON "coffee_shop_seating_areas"("tenantId", "propertyId");
ALTER TABLE "coffee_shop_seating_areas" ADD CONSTRAINT "coffee_shop_seating_areas_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_menu_categories" ADD COLUMN "propertyId" TEXT;
DROP INDEX "coffee_shop_menu_categories_tenantId_idx";
CREATE INDEX "coffee_shop_menu_categories_tenantId_propertyId_idx" ON "coffee_shop_menu_categories"("tenantId", "propertyId");
ALTER TABLE "coffee_shop_menu_categories" ADD CONSTRAINT "coffee_shop_menu_categories_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_menu_items" ADD COLUMN "propertyId" TEXT;
DROP INDEX "coffee_shop_menu_items_tenantId_idx";
CREATE INDEX "coffee_shop_menu_items_tenantId_propertyId_idx" ON "coffee_shop_menu_items"("tenantId", "propertyId");
ALTER TABLE "coffee_shop_menu_items" ADD CONSTRAINT "coffee_shop_menu_items_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_modifier_groups" ADD COLUMN "propertyId" TEXT;
DROP INDEX "coffee_shop_modifier_groups_tenantId_idx";
CREATE INDEX "coffee_shop_modifier_groups_tenantId_propertyId_idx" ON "coffee_shop_modifier_groups"("tenantId", "propertyId");
ALTER TABLE "coffee_shop_modifier_groups" ADD CONSTRAINT "coffee_shop_modifier_groups_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_modifiers" ADD COLUMN "propertyId" TEXT;
DROP INDEX "coffee_shop_modifiers_tenantId_idx";
CREATE INDEX "coffee_shop_modifiers_tenantId_propertyId_idx" ON "coffee_shop_modifiers"("tenantId", "propertyId");
ALTER TABLE "coffee_shop_modifiers" ADD CONSTRAINT "coffee_shop_modifiers_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "coffee_shop_menu_item_modifier_groups" ADD COLUMN "propertyId" TEXT;
DROP INDEX "coffee_shop_menu_item_modifier_groups_tenantId_idx";
CREATE INDEX "coffee_shop_menu_item_modifier_groups_tenantId_propertyId_idx" ON "coffee_shop_menu_item_modifier_groups"("tenantId", "propertyId");
ALTER TABLE "coffee_shop_menu_item_modifier_groups" ADD CONSTRAINT "coffee_shop_menu_item_modifier_groups_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Bar & Lounge
ALTER TABLE "bar_areas" ADD COLUMN "propertyId" TEXT;
DROP INDEX "bar_areas_tenantId_idx";
CREATE INDEX "bar_areas_tenantId_propertyId_idx" ON "bar_areas"("tenantId", "propertyId");
ALTER TABLE "bar_areas" ADD CONSTRAINT "bar_areas_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bar_tables" ADD COLUMN "propertyId" TEXT;
DROP INDEX "bar_tables_tenantId_idx";
CREATE INDEX "bar_tables_tenantId_propertyId_idx" ON "bar_tables"("tenantId", "propertyId");
ALTER TABLE "bar_tables" ADD CONSTRAINT "bar_tables_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bar_seats" ADD COLUMN "propertyId" TEXT;
DROP INDEX "bar_seats_tenantId_idx";
CREATE INDEX "bar_seats_tenantId_propertyId_idx" ON "bar_seats"("tenantId", "propertyId");
ALTER TABLE "bar_seats" ADD CONSTRAINT "bar_seats_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bar_drink_categories" ADD COLUMN "propertyId" TEXT;
DROP INDEX "bar_drink_categories_tenantId_idx";
CREATE INDEX "bar_drink_categories_tenantId_propertyId_idx" ON "bar_drink_categories"("tenantId", "propertyId");
ALTER TABLE "bar_drink_categories" ADD CONSTRAINT "bar_drink_categories_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bar_drinks" ADD COLUMN "propertyId" TEXT;
DROP INDEX "bar_drinks_tenantId_idx";
CREATE INDEX "bar_drinks_tenantId_propertyId_idx" ON "bar_drinks"("tenantId", "propertyId");
ALTER TABLE "bar_drinks" ADD CONSTRAINT "bar_drinks_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Laundry Services
ALTER TABLE "laundry_service_categories" ADD COLUMN "propertyId" TEXT;
DROP INDEX "laundry_service_categories_tenantId_idx";
CREATE INDEX "laundry_service_categories_tenantId_propertyId_idx" ON "laundry_service_categories"("tenantId", "propertyId");
ALTER TABLE "laundry_service_categories" ADD CONSTRAINT "laundry_service_categories_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "laundry_services" ADD COLUMN "propertyId" TEXT;
DROP INDEX "laundry_services_tenantId_idx";
CREATE INDEX "laundry_services_tenantId_propertyId_idx" ON "laundry_services"("tenantId", "propertyId");
ALTER TABLE "laundry_services" ADD CONSTRAINT "laundry_services_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Pool & Recreation
ALTER TABLE "pool_areas" ADD COLUMN "propertyId" TEXT;
DROP INDEX "pool_areas_tenantId_idx";
CREATE INDEX "pool_areas_tenantId_propertyId_idx" ON "pool_areas"("tenantId", "propertyId");
ALTER TABLE "pool_areas" ADD CONSTRAINT "pool_areas_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pool_activity_categories" ADD COLUMN "propertyId" TEXT;
DROP INDEX "pool_activity_categories_tenantId_idx";
CREATE INDEX "pool_activity_categories_tenantId_propertyId_idx" ON "pool_activity_categories"("tenantId", "propertyId");
ALTER TABLE "pool_activity_categories" ADD CONSTRAINT "pool_activity_categories_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pool_activities" ADD COLUMN "propertyId" TEXT;
DROP INDEX "pool_activities_tenantId_idx";
CREATE INDEX "pool_activities_tenantId_propertyId_idx" ON "pool_activities"("tenantId", "propertyId");
ALTER TABLE "pool_activities" ADD CONSTRAINT "pool_activities_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pool_instructors" ADD COLUMN "propertyId" TEXT;
DROP INDEX "pool_instructors_tenantId_idx";
CREATE INDEX "pool_instructors_tenantId_propertyId_idx" ON "pool_instructors"("tenantId", "propertyId");
ALTER TABLE "pool_instructors" ADD CONSTRAINT "pool_instructors_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pool_cabanas" ADD COLUMN "propertyId" TEXT;
DROP INDEX "pool_cabanas_tenantId_idx";
CREATE INDEX "pool_cabanas_tenantId_propertyId_idx" ON "pool_cabanas"("tenantId", "propertyId");
ALTER TABLE "pool_cabanas" ADD CONSTRAINT "pool_cabanas_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pool_loungers" ADD COLUMN "propertyId" TEXT;
DROP INDEX "pool_loungers_tenantId_idx";
CREATE INDEX "pool_loungers_tenantId_propertyId_idx" ON "pool_loungers"("tenantId", "propertyId");
ALTER TABLE "pool_loungers" ADD CONSTRAINT "pool_loungers_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "pool_equipment_items" ADD COLUMN "propertyId" TEXT;
DROP INDEX "pool_equipment_items_tenantId_idx";
CREATE INDEX "pool_equipment_items_tenantId_propertyId_idx" ON "pool_equipment_items"("tenantId", "propertyId");
ALTER TABLE "pool_equipment_items" ADD CONSTRAINT "pool_equipment_items_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Airport Transfers & Transportation
ALTER TABLE "vehicles" ADD COLUMN "propertyId" TEXT;
DROP INDEX "vehicles_tenantId_idx";
CREATE INDEX "vehicles_tenantId_propertyId_idx" ON "vehicles"("tenantId", "propertyId");
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "drivers" ADD COLUMN "propertyId" TEXT;
DROP INDEX "drivers_tenantId_idx";
CREATE INDEX "drivers_tenantId_propertyId_idx" ON "drivers"("tenantId", "propertyId");
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "transfer_service_categories" ADD COLUMN "propertyId" TEXT;
DROP INDEX "transfer_service_categories_tenantId_idx";
CREATE INDEX "transfer_service_categories_tenantId_propertyId_idx" ON "transfer_service_categories"("tenantId", "propertyId");
ALTER TABLE "transfer_service_categories" ADD CONSTRAINT "transfer_service_categories_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "transfer_locations" ADD COLUMN "propertyId" TEXT;
DROP INDEX "transfer_locations_tenantId_idx";
CREATE INDEX "transfer_locations_tenantId_propertyId_idx" ON "transfer_locations"("tenantId", "propertyId");
ALTER TABLE "transfer_locations" ADD CONSTRAINT "transfer_locations_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "transfer_services" ADD COLUMN "propertyId" TEXT;
DROP INDEX "transfer_services_tenantId_idx";
CREATE INDEX "transfer_services_tenantId_propertyId_idx" ON "transfer_services"("tenantId", "propertyId");
ALTER TABLE "transfer_services" ADD CONSTRAINT "transfer_services_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
