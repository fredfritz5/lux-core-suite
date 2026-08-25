-- ============================================================
-- Part 1: Conference & Events Business Unit core domain
-- Every table here is tenantId-only — no propertyId anywhere,
-- Conference & Events genuinely does not depend on Accommodation/Property.
-- ============================================================

CREATE TABLE "conference_venues" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "capacity" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conference_venues_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "conference_venues_tenantId_idx" ON "conference_venues"("tenantId");
ALTER TABLE "conference_venues" ADD CONSTRAINT "conference_venues_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "conference_seating_configurations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conference_seating_configurations_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "conference_seating_configurations_tenantId_idx" ON "conference_seating_configurations"("tenantId");
ALTER TABLE "conference_seating_configurations" ADD CONSTRAINT "conference_seating_configurations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "conference_seating_configurations" ADD CONSTRAINT "conference_seating_configurations_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "conference_venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "conference_venues" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conference_venues" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "conference_venues"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "conference_venues" TO app_user;

ALTER TABLE "conference_seating_configurations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "conference_seating_configurations" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "conference_seating_configurations"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "conference_seating_configurations" TO app_user;

-- ============================================================
-- Part 2: new conferenceEvents.* permission resources — backfilled for
-- GM only (matches "GM matches OWNER on everything" convention). No other
-- existing system role gets a default grant. New tenants get these via
-- DEFAULT_ROLE_RESOURCES at signup instead (permissionCatalog.ts).
-- ============================================================

INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.resource),
       t.id, 'GM', v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('conferenceEvents.dashboard.view'),
  ('conferenceEvents.venues.view'),
  ('conferenceEvents.venues.manage')
) AS v(resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;
