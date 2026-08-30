-- Facilities migration Phase 3: absorb the legacy generic Facility.settings
-- JSON blob's per-type amenity/equipment concepts into real, queryable
-- fields on each Business Unit's own bookable-space model. Facility/
-- FacilityBooking themselves are left untouched (inert, historical) by
-- this migration — no data is copied automatically, since the old system
-- had no real-world usage of note (see audit) and this is purely additive
-- schema for the new fields going forward.

-- Restaurant
CREATE TYPE "RestaurantAreaLocation" AS ENUM ('INDOOR', 'OUTDOOR', 'TERRACE', 'GARDEN', 'POOLSIDE', 'ROOFTOP');
CREATE TYPE "RestaurantAreaView" AS ENUM ('OCEAN', 'GARDEN', 'POOL', 'CITY', 'MOUNTAIN', 'NONE');
CREATE TYPE "RestaurantDiningAreaAmenity" AS ENUM ('OUTDOOR_SEATING', 'PRIVATE_DINING', 'WHEELCHAIR_ACCESSIBLE', 'AIR_CONDITIONING', 'WIFI', 'SCENIC_VIEW');

ALTER TABLE "restaurant_dining_areas"
  ADD COLUMN "location" "RestaurantAreaLocation",
  ADD COLUMN "view" "RestaurantAreaView",
  ADD COLUMN "amenities" "RestaurantDiningAreaAmenity"[] DEFAULT ARRAY[]::"RestaurantDiningAreaAmenity"[];

-- Spa & Wellness
CREATE TYPE "SpaRoomAmenity" AS ENUM ('SAUNA', 'STEAM_ROOM', 'JACUZZI', 'PRIVATE_SHOWER', 'LOCKERS', 'RELAXATION_AREA', 'TOWELS_PROVIDED', 'ROBES_PROVIDED', 'AROMATHERAPY', 'WHEELCHAIR_ACCESSIBLE', 'COUPLES_ROOM');

ALTER TABLE "spa_treatment_rooms"
  ADD COLUMN "amenities" "SpaRoomAmenity"[] DEFAULT ARRAY[]::"SpaRoomAmenity"[];

-- Gym & Fitness
CREATE TYPE "GymAreaAmenity" AS ENUM ('CHANGING_ROOMS', 'SHOWERS', 'LOCKERS', 'WATER_STATION', 'PERSONAL_TRAINING_AREA', 'WHEELCHAIR_ACCESSIBLE', 'AIR_CONDITIONING');

ALTER TABLE "gym_fitness_areas"
  ADD COLUMN "amenities" "GymAreaAmenity"[] DEFAULT ARRAY[]::"GymAreaAmenity"[];

-- Conference & Events
CREATE TYPE "ConferenceVenueAmenity" AS ENUM ('PROJECTOR', 'LED_SCREEN', 'PA_SYSTEM', 'MICROPHONES', 'STAGE', 'SOUND_MIXER', 'LIGHTING', 'WIFI', 'AIR_CONDITIONING', 'POWER_BACKUP', 'WHEELCHAIR_ACCESSIBLE', 'RECORDING_AVAILABLE', 'CATERING_AVAILABLE', 'EXTERNAL_CATERING_ALLOWED');

ALTER TABLE "conference_venues"
  ADD COLUMN "amenities" "ConferenceVenueAmenity"[] DEFAULT ARRAY[]::"ConferenceVenueAmenity"[];

-- Pool & Recreation
CREATE TYPE "PoolAreaType" AS ENUM ('INDOOR', 'OUTDOOR', 'INFINITY', 'LAP', 'CHILDRENS', 'OTHER');
CREATE TYPE "PoolAreaAmenity" AS ENUM ('CHANGING_ROOMS', 'SHOWERS', 'LOCKERS', 'LIFEGUARD_ON_DUTY', 'POOL_BAR', 'JACUZZI', 'WHEELCHAIR_ACCESSIBLE');

ALTER TABLE "pool_areas"
  ADD COLUMN "poolType" "PoolAreaType",
  ADD COLUMN "amenities" "PoolAreaAmenity"[] DEFAULT ARRAY[]::"PoolAreaAmenity"[];
