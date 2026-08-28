// Restaurant Business Unit Program, Phase 11 (inventory/recipe
// integration) — seedDefaultPermissionsForTenant only ever seeds a
// tenant's RolePermission rows ONCE, the very first time that tenant is
// created (permissionService.ts: `if (existing > 0) return`). Every
// tenant that already existed before restaurant.recipes.view/.manage
// were added to DEFAULT_ROLE_RESOURCES will never pick them up on its
// own — this is the dedicated one-off backfill for exactly that gap,
// same reasoning as backfillBusinessUnitProperties.ts.
//
// Never guesses which tenants "should" get the new resource: only grants
// it to a role that already has the sibling resource proving that role
// was already onboarded onto the Restaurant permission system (GM's
// restaurant.menu.manage, KITCHEN's restaurant.tables.view) — a tenant
// that never had Restaurant installed, or a role an Owner deliberately
// stripped restaurant.menu.manage from, is left untouched. Idempotent —
// skipDuplicates makes a second run a no-op.
//
// role_permissions carries RLS (tenant_isolation), so every query below
// runs per-tenant through withTenant rather than a bare `prisma.*` call
// — a bare call with no app.current_tenant_id session var set would
// silently return zero rows instead of erroring (the exact RLS-blindness
// pitfall this codebase has already been burned by once this session).
//
// Run with: npx tsx scripts/backfillRestaurantRecipePermissions.ts
//   (add --dry-run to report without writing anything)

import { prisma } from "../src/shared/db/prisma.js";
import { withTenant } from "../src/shared/db/tenantContext.js";

const DRY_RUN = process.argv.includes("--dry-run");

const GRANTS: { role: string; proxyResource: string; newResources: string[] }[] = [
  { role: "GM", proxyResource: "restaurant.menu.manage", newResources: ["restaurant.recipes.view", "restaurant.recipes.manage"] },
  { role: "KITCHEN", proxyResource: "restaurant.tables.view", newResources: ["restaurant.recipes.view"] },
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
          await tx.rolePermission.createMany({
            data: missing.map((resource) => ({ tenantId: tenant.id, role, resource })),
          });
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
