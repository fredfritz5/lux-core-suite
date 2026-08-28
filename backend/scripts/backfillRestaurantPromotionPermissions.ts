// Restaurant Business Unit Program — same gap, same fix as
// backfillRestaurantRecipePermissions.ts / backfillRestaurantReservationPermissions.ts:
// seedDefaultPermissionsForTenant only ever seeds a tenant's
// RolePermission rows ONCE, so an existing tenant never picks up a
// resource added to DEFAULT_ROLE_RESOURCES after it was created. Grants
// restaurant.promotions.view/.manage to GM only (a promo campaign is a
// decision-maker action, same tier as automation/settings — not
// something KITCHEN/FRONT_DESK get by default, though an Owner can
// still grant it manually from Staff Permissions). Idempotent —
// skipDuplicates makes a second run a no-op.
//
// Run with: npx tsx scripts/backfillRestaurantPromotionPermissions.ts
//   (add --dry-run to report without writing anything)

import { prisma } from "../src/shared/db/prisma.js";
import { withTenant } from "../src/shared/db/tenantContext.js";

const DRY_RUN = process.argv.includes("--dry-run");

const GRANTS: { role: string; proxyResource: string; newResources: string[] }[] = [
  { role: "GM", proxyResource: "restaurant.menu.manage", newResources: ["restaurant.promotions.view", "restaurant.promotions.manage"] },
];

async function main() {
  console.log(DRY_RUN ? "=== DRY RUN — no writes will be made ===" : "=== LIVE RUN ===");

  const tenants = await prisma.tenant.findMany({ select: { id: true, name: true } });
  let totalGranted = 0;
  let tenantsTouched = 0;

  for (const tenant of tenants) {
    const granted = await withTenant(tenant.id, async (tx) => {
      let grantedForTenant = 0;
      for (const { role, proxyResource, newResources } of GRANTS) {
        const hasProxy = await tx.rolePermission.findFirst({ where: { tenantId: tenant.id, role, resource: proxyResource } });
        if (!hasProxy) continue;

        const existing = await tx.rolePermission.findMany({
          where: { tenantId: tenant.id, role, resource: { in: newResources } },
          select: { resource: true },
        });
        const already = new Set(existing.map((r) => r.resource));
        const missing = newResources.filter((r) => !already.has(r));
        if (missing.length === 0) continue;

        console.log(`${tenant.name} (${tenant.id}) / ${role}: ${DRY_RUN ? "would grant" : "granting"} ${missing.join(", ")}`);
        if (!DRY_RUN) {
          await tx.rolePermission.createMany({ data: missing.map((resource) => ({ tenantId: tenant.id, role, resource })) });
        }
        grantedForTenant += missing.length;
      }
      return grantedForTenant;
    });

    if (granted > 0) {
      totalGranted += granted;
      tenantsTouched += 1;
    }
  }

  console.log(`\nDone. ${tenantsTouched} tenant(s) affected, ${totalGranted} row(s) ${DRY_RUN ? "would be granted" : "granted"}.`);
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
