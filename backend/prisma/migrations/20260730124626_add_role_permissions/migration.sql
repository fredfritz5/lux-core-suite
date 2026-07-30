-- CreateTable
CREATE TABLE "role_permissions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "resource" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "role_permissions_tenantId_idx" ON "role_permissions"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_tenantId_role_resource_key" ON "role_permissions"("tenantId", "role", "resource");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: every EXISTING tenant gets today's exact access, seeded as
-- real rows — this changes zero real behavior on its own. New tenants
-- from here on get seeded by application code at signup instead (see
-- seedDefaultPermissionsForTenant); this one-time backfill is only for
-- tenants that already existed before this table did.
INSERT INTO "role_permissions" ("id", "tenantId", "role", "resource", "createdAt")
SELECT md5(random()::text || clock_timestamp()::text || t.id || v.role || v.resource),
       t.id, v.role::"UserRole", v.resource, now()
FROM "tenants" t
CROSS JOIN (VALUES
  ('GM','accounting'), ('GM','channels'), ('GM','facilities_manage'), ('GM','facilities_book'),
  ('GM','guest_services'), ('GM','housekeeping'), ('GM','housekeeping_assign'), ('GM','kitchen_menu'),
  ('GM','kitchen_orders'), ('GM','kitchen_manage'), ('GM','laundry_request'), ('GM','laundry_manage'),
  ('GM','media'), ('GM','payments'), ('GM','properties'), ('GM','reports'), ('GM','reservations'),
  ('GM','security'), ('GM','security_create'), ('GM','staff'), ('GM','staff_activity'), ('GM','suppliers'),
  ('FRONT_DESK','facilities_book'), ('FRONT_DESK','guest_services'), ('FRONT_DESK','kitchen_orders'),
  ('FRONT_DESK','laundry_request'), ('FRONT_DESK','payments'), ('FRONT_DESK','reservations'), ('FRONT_DESK','security_create'),
  ('HOUSEKEEPING','guest_services'), ('HOUSEKEEPING','housekeeping'), ('HOUSEKEEPING','laundry_request'),
  ('KITCHEN','kitchen_orders'), ('KITCHEN','kitchen_manage'),
  ('LAUNDRY','laundry_request'), ('LAUNDRY','laundry_manage'),
  ('SECURITY','security'), ('SECURITY','security_create'),
  ('ACCOUNTING','accounting'), ('ACCOUNTING','payments'), ('ACCOUNTING','reports'), ('ACCOUNTING','suppliers')
) AS v(role, resource)
ON CONFLICT ("tenantId", "role", "resource") DO NOTHING;

