-- CreateEnum
CREATE TYPE "ChannelPlatform" AS ENUM ('BOOKING_COM', 'AIRBNB', 'OTHER');

-- AlterTable: externalUid is nullable, so this is safe even with existing
-- rows — Postgres unique constraints allow any number of NULLs.
ALTER TABLE "reservations" ADD COLUMN "externalUid" TEXT;
CREATE UNIQUE INDEX "reservations_externalUid_key" ON "reservations"("externalUid");

-- CreateTable
CREATE TABLE "channels" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "platform" "ChannelPlatform" NOT NULL,
    "importUrl" TEXT NOT NULL,
    "lastSyncAt" TIMESTAMP(3),
    "lastSyncError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channels_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channels_tenantId_idx" ON "channels"("tenantId");

-- AddForeignKey
ALTER TABLE "channels" ADD CONSTRAINT "channels_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "channels" ADD CONSTRAINT "channels_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Row-level security, same pattern as every other tenant-owned table.
ALTER TABLE "channels" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "channels" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "channels"
  USING ("tenantId" = current_setting('app.current_tenant_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON "channels" TO app_user;

