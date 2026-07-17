-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('OWNER', 'GM', 'FRONT_DESK', 'HOUSEKEEPING', 'AI_SERVICE');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_tenantId_idx" ON "users"("tenantId");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Deliberately NOT row-level-secured, same reasoning as "tenants": logging
-- in requires looking a user up by email BEFORE any tenant context is known
-- (that's literally what login determines), so RLS filtering by tenantId
-- would make login impossible. Once a token exists, everything the user
-- touches afterward (properties, rooms, reservations) is fully RLS-scoped.
GRANT SELECT, INSERT, UPDATE, DELETE ON "users" TO app_user;
