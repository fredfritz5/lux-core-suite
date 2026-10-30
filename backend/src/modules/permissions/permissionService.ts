import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { RESOURCES, DEFAULT_ROLE_RESOURCES, LEGACY_IMPLIED_RESOURCES, expandEffectiveResources, type Resource } from "./permissionCatalog.js";
import { getRole } from "../roles/roleService.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";

// WP-8A1 — serializes every change to "who holds what authority" within
// one tenant: setRoleResources (the Owner's permission grid) and
// grantSystemAccess (login provisioning, with its grant ceiling) both take
// this transaction-scoped Postgres advisory lock first. Without it, a
// grant-ceiling check could read the target role's grants, an Owner's
// concurrent grid edit could then widen that role (or narrow the
// grantor's), and the provisioning would commit against a decision made
// on data that was no longer true. pg_advisory_xact_lock releases
// automatically at COMMIT/ROLLBACK, so there is nothing to clean up and
// no way to leak a held lock. No schema change: advisory locks are
// keyed by an integer, not a table.
export async function lockTenantAuthorization(tx: Prisma.TransactionClient, tenantId: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`hc:authz:${tenantId}`}, 0))`;
}

// WP-8A1 — the grant ceiling must never trust the 30 s in-process cache
// (an attacker who could predict a stale entry could otherwise be judged
// against grants that were already revoked). Reads RolePermission rows
// directly through the caller's own transaction and applies the same
// legacy implications hasPermission does, so "effective" means the same
// thing at both the route gate and the ceiling.
export async function getEffectiveResourcesUncached(tx: Prisma.TransactionClient, tenantId: string, role: string): Promise<Set<string>> {
  const rows = await tx.rolePermission.findMany({ where: { tenantId, role }, select: { resource: true } });
  return expandEffectiveResources(rows.map((r) => r.resource));
}

type UserRole = string;

const RESOURCE_UNIT_PREFIXES: Record<string, string> = {
  accommodation: "accommodation",
  restaurant: "restaurant",
  kitchen: "restaurant", // kitchen.orders.* (Phase 1(b)) belong to the Restaurant unit
  spa: "spa",
  gym: "gym",
  bar: "bar",
  coffeeShop: "coffee_shop",
  conferenceEvents: "conference_events",
  laundryServices: "laundry_services",
  poolRecreation: "pool_recreation",
  transportation: "transportation",
};

// WP-8C — platform-level keys that are nevertheless unit-specific. They are
// not dotted (they predate the dotted catalogue), so the prefix rule below
// cannot classify them. Everything else without a dot (payments, staff,
// reports, inventory_*, maintenance_*, …) is a deliberately shared service:
// a Business-Unit-limited role or assignment still receives it when granted,
// and that cross-unit reach is therefore an explicit, audited grant.
export const UNIT_SPECIFIC_SHARED_KEYS: Readonly<Record<string, string>> = {
  kitchen_orders: "restaurant",
  kitchen_manage: "restaurant",
  kitchen_menu: "restaurant",
};

export function businessUnitForPermissionResource(resource: string): string | null {
  const prefix = resource.split(".", 1)[0];
  if (resource.includes(".")) return RESOURCE_UNIT_PREFIXES[prefix] ?? null;
  return UNIT_SPECIFIC_SHARED_KEYS[resource] ?? null;
}

// WP-8C — does a Business-Unit-narrowed ASSIGNMENT cover this key? An
// assignment with no business unit imposes no extra narrowing (the role's own
// scope still applies). With one, unit-specific keys must belong to that unit;
// shared keys pass (see UNIT_SPECIFIC_SHARED_KEYS).
export function resourceFitsAssignmentUnit(assignmentBusinessUnitId: string | null, resource: string): boolean {
  if (!assignmentBusinessUnitId) return true;
  const unit = businessUnitForPermissionResource(resource);
  return unit === null || unit === assignmentBusinessUnitId;
}

export function resourceFitsRoleScope(role: { scope: string; businessUnitId: string | null } | null | undefined, resource: string): boolean {
  if (!role || role.scope !== "BUSINESS_UNIT") return true;
  const resourceUnit = businessUnitForPermissionResource(resource);
  return resourceUnit === null || resourceUnit === role.businessUnitId;
}

// A short-lived in-memory cache so requirePermission (which runs on every
// gated request) isn't a database round-trip every single time — the
// alternative (checking the table on every request with no cache) would
// add real latency to the busiest routes in the app for a value that
// changes maybe a few times a year. 30s is short enough that an Owner
// changing a permission takes effect almost immediately, long enough to
// absorb real request volume.
const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { grants: Set<string>; expiresAt: number }>();

function cacheKey(tenantId: string, role: UserRole) {
  return `${tenantId}:${role}`;
}

export function invalidatePermissionCache(tenantId: string): void {
  for (const key of cache.keys()) {
    if (key.startsWith(`${tenantId}:`)) cache.delete(key);
  }
}

export async function getGrantedResources(tenantId: string, role: UserRole): Promise<Set<string>> {
  const key = cacheKey(tenantId, role);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.grants;

  const rows = await withTenant(tenantId, (tx) =>
    tx.rolePermission.findMany({ where: { tenantId, role }, select: { resource: true } }),
  );
  // WP-8A1 — cached as the EFFECTIVE set (explicit grants plus the legacy
  // implications in permissionCatalog.ts), so every caller below sees the
  // same answer the grant ceiling computes uncached.
  const grants = expandEffectiveResources(rows.map((r) => r.resource));
  cache.set(key, { grants, expiresAt: Date.now() + CACHE_TTL_MS });
  return grants;
}

// What the currently-signed-in user's own nav/UI should show — every staff
// member can call this about themselves (unlike getPermissionGrid, which
// is Owner-only and covers every role at once). A role flagged
// bypassesPermissionChecks (OWNER, AI_SERVICE) gets every resource back —
// was an inline `role === "OWNER" || role === "AI_SERVICE"` string check
// before roles became data-driven, now a real lookup against Role.
export async function getMyResources(tenantId: string, role: UserRole): Promise<Resource[]> {
  const roleRow = await getRole(tenantId, role);
  if (roleRow?.bypassesPermissionChecks) return [...RESOURCES];
  return [...(await getGrantedResources(tenantId, role))].filter((resource) => resourceFitsRoleScope(roleRow, resource)) as Resource[];
}

export async function hasPermission(tenantId: string, role: UserRole, resource: Resource): Promise<boolean> {
  // A role flagged bypassesPermissionChecks (OWNER, AI_SERVICE) is never
  // checked against the table at all — an Owner can never lock themselves
  // out by misconfiguring their own permissions, and AI_SERVICE isn't a
  // human staff member an Owner configures here, so it stays out of the
  // grid entirely.
  const roleRow = await getRole(tenantId, role);
  if (roleRow?.bypassesPermissionChecks) return true;
  if (!resourceFitsRoleScope(roleRow, resource)) return false;
  const grants = await getGrantedResources(tenantId, role);
  return grants.has(resource);
}

// WP-8A2 — read-only description of one role's authority, distinguishing
// the three things the Owner's grid previously collapsed into one tick box:
//   - explicit:  RolePermission rows actually stored for the role;
//   - effective: what hasPermission/requirePermission will answer once the
//                30 s gate cache refreshes (explicit + LEGACY_IMPLIED_RESOURCES,
//                or every resource for a bypass role);
//   - impliedBy: for each effective-but-not-explicit key, the requirement
//                sets that currently imply it (so the UI can say "still
//                effective because the role holds `reservations`").
// Reads RolePermission directly (uncached) so a grid that was just saved
// shows the stored truth, never a stale cache entry. Pure read: no lock,
// no write, no change to the implication rules themselves.
export interface RoleAuthorityDescription {
  explicit: string[];
  effective: string[];
  impliedBy: Record<string, string[][]>;
}

export function describeAuthority(explicitGrants: Iterable<string>, bypassesPermissionChecks: boolean): RoleAuthorityDescription {
  const explicit = [...new Set(explicitGrants)].filter((r) => (RESOURCES as readonly string[]).includes(r)).sort();
  if (bypassesPermissionChecks) {
    return { explicit, effective: [...RESOURCES], impliedBy: {} };
  }
  const effectiveSet = expandEffectiveResources(explicit);
  const explicitSet = new Set(explicit);
  const impliedBy: Record<string, string[][]> = {};
  for (const [implied, requirementSets] of Object.entries(LEGACY_IMPLIED_RESOURCES) as [string, string[][]][]) {
    if (explicitSet.has(implied) || !effectiveSet.has(implied)) continue;
    impliedBy[implied] = requirementSets.filter((set) => set.every((key) => explicitSet.has(key)));
  }
  return { explicit, effective: [...effectiveSet].sort(), impliedBy };
}

export async function getExplicitResourcesByRole(tenantId: string): Promise<Map<string, string[]>> {
  const rows = await withTenant(tenantId, (tx) =>
    tx.rolePermission.findMany({ where: { tenantId }, select: { role: true, resource: true } }),
  );
  const byRole = new Map<string, string[]>();
  for (const row of rows) {
    const list = byRole.get(row.role) ?? [];
    list.push(row.resource);
    byRole.set(row.role, list);
  }
  return byRole;
}

// Returns the full grid: every configurable role x every resource,
// currently-granted ones flagged — what the Staff Permissions page renders.
export async function getPermissionGrid(tenantId: string) {
  const rows = await withTenant(tenantId, (tx) =>
    tx.rolePermission.findMany({ where: { tenantId }, select: { role: true, resource: true } }),
  );
  const granted = new Set(rows.map((r) => `${r.role}:${r.resource}`));
  const roles = Object.keys(DEFAULT_ROLE_RESOURCES);
  return roles.map((role) => ({
    role,
    resources: RESOURCES.map((resource) => ({ resource, granted: granted.has(`${role}:${resource}`) })),
  }));
}

// Replaces one role's entire granted-resource set in one call — simpler
// for the Owner's UI (a full grid of checkboxes submitted together) than
// toggling individual rows one request at a time.
export async function setRoleResources(tenantId: string, role: UserRole, resources: Resource[]): Promise<void> {
  const roleRow = await getRole(tenantId, role);
  const invalid = resources.filter((resource) => !resourceFitsRoleScope(roleRow, resource));
  if (invalid.length > 0) throw new Error(`Role scope does not allow: ${invalid.join(", ")}`);
  await withTenant(tenantId, async (tx) => {
    // WP-8A1 — same lock grantSystemAccess's ceiling check holds; see
    // lockTenantAuthorization above.
    await lockTenantAuthorization(tx, tenantId);
    // WP-8B — read the explicit grants under the lock, so the audit diff is
    // exactly what this transaction replaced.
    const previous = await tx.rolePermission.findMany({ where: { tenantId, role }, select: { resource: true } });
    await tx.rolePermission.deleteMany({ where: { tenantId, role } });
    if (resources.length > 0) {
      await tx.rolePermission.createMany({
        data: resources.map((resource) => ({ tenantId, role, resource })),
      });
    }
    const before = new Set(previous.map((p) => p.resource));
    const after = new Set<string>(resources);
    const added = [...after].filter((r) => !before.has(r)).sort();
    const removed = [...before].filter((r) => !after.has(r)).sort();
    if (added.length > 0 || removed.length > 0) {
      // Tenant-level event (no property): visible to the Owner only.
      await recordAuditEvent(tx, tenantId, {
        action: "role.permissions.updated",
        resourceType: "role",
        resourceId: role,
        propertyId: null,
        changes: [{ field: "explicitGrants", from: before.size, to: after.size }],
        metadata: { role, added, removed },
      });
    }
  });
  invalidatePermissionCache(tenantId);
}

// Called once per tenant the first time this system needs data for it —
// see tenantRoutes.ts's POST /tenants for where this actually gets invoked.
// Accepts an optional existingTx so signup can run this as part of its own
// single all-or-nothing transaction (see withTenant's own doc comment).
// Tenant bootstrap does a lot of work in one transaction and runs on whatever host the product is installed on (a small VM at signup):
// give it room, without raising the limit for ordinary requests.
const BOOTSTRAP_TX = { timeout: 30_000, maxWait: 15_000 } as const;

export async function seedDefaultPermissionsForTenant(tenantId: string, existingTx?: Prisma.TransactionClient): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.rolePermission.count({ where: { tenantId } });
    if (existing > 0) return;

    const data = (Object.entries(DEFAULT_ROLE_RESOURCES) as [string, Resource[]][]).flatMap(([role, resources]) =>
      resources.map((resource) => ({ tenantId, role, resource })),
    );
    await tx.rolePermission.createMany({ data });
  }, existingTx, BOOTSTRAP_TX);
}
