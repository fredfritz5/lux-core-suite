import type { Prisma } from "@prisma/client";
import { RESOURCES } from "./permissionCatalog.js";
import { getEffectiveResourcesUncached, resourceFitsAssignmentUnit, resourceFitsRoleScope } from "./permissionService.js";

// WP-8C — the grant ceiling for multi-role actors. WP-8A1's ceiling asked
// "does the target role's effective set fit inside the ACTOR'S ROLE's set?".
// With branch-scoped assignments the honest question is "inside what the
// actor can actually do AT THE BRANCH BEING GRANTED": the primary role (only
// where it applies) plus every ACTIVE assignment at that branch, each judged
// with its own unit narrowing. Everything is read through the caller's
// transaction, uncached, under the tenant authorization lock — a concurrent
// grid edit or revocation can never be judged against stale data.

async function roleScopedEffective(
  tx: Prisma.TransactionClient,
  tenantId: string,
  roleKey: string,
  businessUnitId: string | null,
): Promise<Set<string> | "ALL" | null> {
  const role = await tx.role.findUnique({
    where: { tenantId_key: { tenantId, key: roleKey } },
    select: { scope: true, businessUnitId: true, bypassesPermissionChecks: true },
  });
  if (!role) return null;
  if (role.bypassesPermissionChecks) return "ALL";
  const raw = await getEffectiveResourcesUncached(tx, tenantId, roleKey);
  const out = new Set<string>();
  for (const r of raw) {
    if (resourceFitsRoleScope(role, r) && resourceFitsAssignmentUnit(businessUnitId, r)) {
      out.add(r);
    }
  }
  return out;
}

// What a role would grant if assigned (optionally narrowed to one unit).
export async function effectiveResourcesOfRoleAssignment(
  tx: Prisma.TransactionClient,
  tenantId: string,
  roleKey: string,
  businessUnitId: string | null,
): Promise<Set<string>> {
  const scoped = await roleScopedEffective(tx, tenantId, roleKey, businessUnitId);
  if (scoped === "ALL") return new Set<string>(RESOURCES);
  return scoped ?? new Set<string>();
}

// What `userId` can do at `propertyId` right now.
export async function effectiveResourcesAtBranchUncached(
  tx: Prisma.TransactionClient,
  tenantId: string,
  user: { id: string; role: string },
  propertyId: string,
): Promise<Set<string>> {
  const primary = await roleScopedEffective(tx, tenantId, user.role, null);
  if (primary === "ALL") return new Set<string>(RESOURCES);

  const out = new Set<string>();
  // Does the primary role apply at this branch? Same rule as the request path.
  const staff = await tx.staff.findFirst({ where: { userId: user.id }, select: { primaryPropertyId: true } });
  let primaryBranch: string | null = staff?.primaryPropertyId ?? null;
  if (!primaryBranch) {
    const properties = await tx.property.findMany({ select: { id: true } });
    if (properties.length === 1) primaryBranch = properties[0].id;
  }
  if (primary && primaryBranch === propertyId) for (const r of primary) out.add(r);

  const assignments = await tx.userRoleAssignment.findMany({
    where: { tenantId, userId: user.id, propertyId, status: "ACTIVE" },
    select: { roleKey: true, businessUnitId: true },
  });
  for (const a of assignments) {
    const eff = await roleScopedEffective(tx, tenantId, a.roleKey, a.businessUnitId);
    if (eff === "ALL" || eff === null) continue; // bypass roles are never assignable; a vanished role grants nothing
    for (const r of eff) out.add(r);
  }
  return out;
}
