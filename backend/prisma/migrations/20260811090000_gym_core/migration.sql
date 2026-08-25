-- ============================================================
-- Part 1: Gym Business Unit core domain
-- Every table here is tenantId-only — no propertyId anywhere,
-- Gym genuinely does not depend on Accommodation/Property.
-- ============================================================

CREATE TABLE "gym_membership_plans" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(10,2) NOT NULL,
    "durationDays" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gym_membership_plans_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "gym_membership_plans_tenantId_idx" ON "gym_membership_plans"("tenantId");
ALTER TABLE "gym_membership_plans" ADD CONSTRAINT "gym_membership_plans_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TYPE "GymMembershipStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'SUSPENDED', 'CANCELLED');

CREATE TABLE "gym_members" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "status" "GymMembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gym_members_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "gym_members_tenantId_idx" ON "gym_members"("tenantId");
ALTER TABLE "gym_members" ADD CONSTRAINT "gym_members_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_members" ADD CONSTRAINT "gym_members_planId_fkey" FOREIGN KEY ("planId") REFERENCES "gym_membership_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "gym_trainers" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "bio" TEXT,
    "specialties" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gym_trainers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "gym_trainers_tenantId_idx" ON "gym_trainers"("tenantId");
ALTER TABLE "gym_trainers" ADD CONSTRAINT "gym_trainers_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "gym_fitness_areas" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gym_fitness_areas_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "gym_fitness_areas_tenantId_idx" ON "gym_fitness_areas"("tenantId");
ALTER TABLE "gym_fitness_areas" ADD CONSTRAINT "gym_fitness_areas_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "gym_equipment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "fitnessAreaId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gym_equipment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "gym_equipment_tenantId_idx" ON "gym_equipment"("tenantId");
ALTER TABLE "gym_equipment" ADD CONSTRAINT "gym_equipment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "gym_equipment" ADD CONSTRAINT "gym_equipment_fitnessAreaId_fkey" FOREIGN KEY ("fitnessAreaId") REFERENCES "gym_fitness_areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "gym_membership_plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_membership_plans" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "gym_membership_plans"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_membership_plans" TO app_user;

ALTER TABLE "gym_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_members" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "gym_members"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_members" TO app_user;

ALTER TABLE "gym_trainers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_trainers" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "gym_trainers"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_trainers" TO app_user;

ALTER TABLE "gym_fitness_areas" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_fitness_areas" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "gym_fitness_areas"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_fitness_areas" TO app_user;

ALTER TABLE "gym_equipment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "gym_equipment" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "gym_equipment"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "gym_equipment" TO app_user;

-- ============================================================
-- Part 2: trainer photos reuse the existing polymorphic MediaAsset —
-- one additive enum value, its own standalone statement (Postgres
-- requires ALTER TYPE ... ADD VALUE isolated from other enum use in the
-- same transaction).
-- ============================================================

ALTER TYPE "MediaCategory" ADD VALUE 'GYM_TRAINER';

-- ============================================================
-- Part 3: new gym.* permission resources — backfilled for GM only
-- (matches "GM matches OWNER on everything" convention). No other
-- existing system role gets a default grant. New tenants get these via
-- DEFAULT_ROLE_RESOURCES at signup instead (permissionCatalog.ts).
-- ============================================================

INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.resource),
       t.id, 'GM', v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('gym.dashboard.view'),
  ('gym.plans.view'),
  ('gym.plans.manage'),
  ('gym.members.view'),
  ('gym.members.manage'),
  ('gym.trainers.view'),
  ('gym.trainers.manage'),
  ('gym.fitnessAreas.view'),
  ('gym.fitnessAreas.manage'),
  ('gym.equipment.view'),
  ('gym.equipment.manage')
) AS v(resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
