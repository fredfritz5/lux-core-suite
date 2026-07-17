-- AlterTable: nullable, so this is safe even with existing tenant rows.
ALTER TABLE "tenants" ADD COLUMN "suspendedAt" TIMESTAMP(3);

-- CreateTable: no RLS on purpose — this table isn't tenant data at all,
-- it's the operator identity that sits above every tenant, same reasoning
-- "tenants"/"users" have none.
CREATE TABLE "super_admin_users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "super_admin_users_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "super_admin_users_email_key" ON "super_admin_users"("email");

-- app_user still needs plain read/write access to this table (no RLS to
-- bypass here, but it's not the table owner either).
GRANT SELECT, INSERT, UPDATE, DELETE ON "super_admin_users" TO app_user;
