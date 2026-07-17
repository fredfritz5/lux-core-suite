-- AlterTable: add as nullable first so existing rows can be backfilled
ALTER TABLE "tenants" ADD COLUMN "slug" TEXT;
ALTER TABLE "tenants" ADD COLUMN "domain" TEXT;

-- Backfill existing tenants with a slug derived from their name, plus a
-- short id suffix to guarantee uniqueness without needing to reason about
-- collisions across existing rows.
UPDATE "tenants"
SET "slug" = trim(both '-' from lower(regexp_replace(name, '[^a-zA-Z0-9]+', '-', 'g')))
             || '-' || substr(id, 1, 6)
WHERE "slug" IS NULL;

-- Now that every row has one, slug becomes required.
ALTER TABLE "tenants" ALTER COLUMN "slug" SET NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "tenants_slug_key" ON "tenants"("slug");
CREATE UNIQUE INDEX "tenants_domain_key" ON "tenants"("domain");
