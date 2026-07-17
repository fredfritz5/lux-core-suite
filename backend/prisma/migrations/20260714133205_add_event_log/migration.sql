-- CreateTable
CREATE TABLE "event_log" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "event_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "event_log_processedAt_createdAt_idx" ON "event_log"("processedAt", "createdAt");

-- AddForeignKey
ALTER TABLE "event_log" ADD CONSTRAINT "event_log_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Deliberately NOT row-level-secured. Every other table's RLS assumes a
-- request scoped to one tenant (via withTenant). The outbox dispatcher is
-- different: it's a trusted background process that must read pending
-- events across ALL tenants in one query, not one tenant's request context.
-- Same reasoning as "tenants" and "users" being ungoverned by RLS.
GRANT SELECT, INSERT, UPDATE, DELETE ON "event_log" TO app_user;
