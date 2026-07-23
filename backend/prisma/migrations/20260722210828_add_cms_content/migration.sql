-- CreateTable
CREATE TABLE "hero_content" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "headline" TEXT,
    "subheadline" TEXT,
    "videoUrl" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hero_content_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_entries" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "faq_entries" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "faq_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "footer_content" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "tagline" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "footer_content_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "hero_content_tenantId_key" ON "hero_content"("tenantId");

-- CreateIndex
CREATE INDEX "policy_entries_tenantId_sortOrder_idx" ON "policy_entries"("tenantId", "sortOrder");

-- CreateIndex
CREATE INDEX "faq_entries_tenantId_sortOrder_idx" ON "faq_entries"("tenantId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "footer_content_tenantId_key" ON "footer_content"("tenantId");

-- AddForeignKey
ALTER TABLE "hero_content" ADD CONSTRAINT "hero_content_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_entries" ADD CONSTRAINT "policy_entries_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "faq_entries" ADD CONSTRAINT "faq_entries_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "footer_content" ADD CONSTRAINT "footer_content_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "hero_content" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hero_content" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "hero_content"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "hero_content" TO app_user;

ALTER TABLE "policy_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "policy_entries" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "policy_entries"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "policy_entries" TO app_user;

ALTER TABLE "faq_entries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "faq_entries" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "faq_entries"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "faq_entries" TO app_user;

ALTER TABLE "footer_content" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "footer_content" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "footer_content"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "footer_content" TO app_user;
