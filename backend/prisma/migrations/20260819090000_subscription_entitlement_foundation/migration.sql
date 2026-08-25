-- ============================================================
-- Subscription -> Entitlement -> Property -> Business Unit Installation
-- foundation. Additive only: 4 new tables, 1 new enum, no existing table
-- altered (Tenant's new relation fields are Prisma-side only — a 1:1/1:N
-- relation needs no column on the "one" side).
--
-- SUBSCRIPTION/ENTITLEMENT answers "what is this organization allowed to
-- use." BusinessUnitInstallation (Platform Consolidation Phase B) answers
-- "what is actually active, and where." Deliberately separate.
-- ============================================================

CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIAL', 'PENDING', 'ACTIVE', 'PAST_DUE', 'SUSPENDED', 'CANCELLED', 'EXPIRED');

CREATE TABLE "subscription_plans" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "priceAmount" DECIMAL(10,2),
    "currency" TEXT NOT NULL DEFAULT 'KES',
    "billingInterval" TEXT NOT NULL DEFAULT 'MONTHLY',
    "maxBusinessUnits" INTEGER,
    "maxProperties" INTEGER,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "isPubliclyOffered" BOOLEAN NOT NULL DEFAULT true,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "subscription_plans_key_key" ON "subscription_plans"("key");

-- subscription_plans is platform configuration, not per-tenant data — no
-- tenantId column, no RLS. Same treatment as the BUSINESS_UNITS registry
-- itself (a platform-wide catalog, not tenant-owned).

CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'TRIAL',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "currentPeriodEnd" TIMESTAMP(3),
    "trialEndsAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "billingMetadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "subscriptions_tenantId_key" ON "subscriptions"("tenantId");
CREATE INDEX "subscriptions_tenantId_idx" ON "subscriptions"("tenantId");
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "subscription_entitlements" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "businessUnitId" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "subscription_entitlements_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "subscription_entitlements_tenantId_businessUnitId_key" ON "subscription_entitlements"("tenantId", "businessUnitId");
CREATE INDEX "subscription_entitlements_tenantId_idx" ON "subscription_entitlements"("tenantId");
ALTER TABLE "subscription_entitlements" ADD CONSTRAINT "subscription_entitlements_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "subscription_entitlements" ADD CONSTRAINT "subscription_entitlements_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "subscription_events" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "fromPlanId" TEXT,
    "toPlanId" TEXT,
    "fromStatus" TEXT,
    "toStatus" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "subscription_events_tenantId_idx" ON "subscription_events"("tenantId");
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "subscription_events" ADD CONSTRAINT "subscription_events_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security on every tenant-owned table, same pattern as every
-- other table in this schema.
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscriptions" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "subscriptions"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "subscriptions" TO app_user;

ALTER TABLE "subscription_entitlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_entitlements" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "subscription_entitlements"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "subscription_entitlements" TO app_user;

ALTER TABLE "subscription_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "subscription_events"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "subscription_events" TO app_user;

-- subscription_plans has no RLS (platform-wide catalog, not tenant data —
-- see the CREATE TABLE comment above) but app_user still needs to read it.
GRANT SELECT ON "subscription_plans" TO app_user;

-- ============================================================
-- Seed the 4 initial plans. Configuration, not per-tenant data, so it's
-- seeded here (every environment gets it the moment this migration
-- runs) rather than via a separate script. Prices are placeholders,
-- freely editable later — not a commercial decision baked into code.
-- ============================================================

INSERT INTO "subscription_plans"
  ("id", "key", "name", "description", "priceAmount", "maxBusinessUnits", "maxProperties", "displayOrder", "updatedAt")
VALUES
  (md5(random()::text || clock_timestamp()::text || 'single_unit'), 'single_unit', 'Single Unit',
   'For organizations that operate exactly one Business Unit — a standalone Spa, Restaurant, Gym, Bar, Laundry, Coffee Shop, or any other single service. You choose which one.',
   2500, 1, 1, 1, now()),
  (md5(random()::text || clock_timestamp()::text || 'starter'), 'starter', 'Starter',
   'For smaller hospitality operations running a handful of Business Units together.',
   8000, 4, 1, 2, now()),
  (md5(random()::text || clock_timestamp()::text || 'professional'), 'professional', 'Professional',
   'For established hotels and resorts running most of their operation on one platform.',
   20000, 10, 3, 3, now()),
  (md5(random()::text || clock_timestamp()::text || 'enterprise'), 'enterprise', 'Enterprise',
   'For large hotels, resorts, and multi-property hospitality groups. Every Business Unit, unlimited properties.',
   NULL, NULL, NULL, 4, now());
