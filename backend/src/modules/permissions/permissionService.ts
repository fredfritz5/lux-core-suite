import { withTenant } from "../../shared/db/tenantContext.js";
import { RESOURCES, DEFAULT_ROLE_RESOURCES, type Resource } from "./permissionCatalog.js";
import type { UserRole } from "@prisma/client";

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

async function getGrantedResources(tenantId: string, role: UserRole): Promise<Set<string>> {
  const key = cacheKey(tenantId, role);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.grants;

  const rows = await withTenant(tenantId, (tx) =>
    tx.rolePermission.findMany({ where: { tenantId, role }, select: { resource: true } }),
  );
  const grants = new Set(rows.map((r) => r.resource));
  cache.set(key, { grants, expiresAt: Date.now() + CACHE_TTL_MS });
  return grants;
}

// What the currently-signed-in user's own nav/UI should show — every staff
// member can call this about themselves (unlike getPermissionGrid, which
// is Owner-only and covers every role at once). OWNER and AI_SERVICE get
// every resource back, matching their table-bypass in hasPermission.
export async function getMyResources(tenantId: string, role: UserRole): Promise<Resource[]> {
  if (role === "OWNER" || role === "AI_SERVICE") return [...RESOURCES];
  return [...(await getGrantedResources(tenantId, role))] as Resource[];
}

export async function hasPermission(tenantId: string, role: UserRole, resource: Resource): Promise<boolean> {
  // OWNER and the AI_SERVICE machine account are never checked against the
  // table at all — an Owner can never lock themselves out by misconfiguring
  // their own permissions, and AI_SERVICE isn't a human staff member an
  // Owner configures here, so it stays out of the grid entirely.
  if (role === "OWNER" || role === "AI_SERVICE") return true;
  const grants = await getGrantedResources(tenantId, role);
  return grants.has(resource);
}

// Returns the full grid: every configurable role x every resource,
// currently-granted ones flagged — what the Staff Permissions page renders.
export async function getPermissionGrid(tenantId: string) {
  const rows = await withTenant(tenantId, (tx) =>
    tx.rolePermission.findMany({ where: { tenantId }, select: { role: true, resource: true } }),
  );
  const granted = new Set(rows.map((r) => `${r.role}:${r.resource}`));
  const roles = Object.keys(DEFAULT_ROLE_RESOURCES) as Exclude<UserRole, "OWNER" | "AI_SERVICE">[];
  return roles.map((role) => ({
    role,
    resources: RESOURCES.map((resource) => ({ resource, granted: granted.has(`${role}:${resource}`) })),
  }));
}

// Replaces one role's entire granted-resource set in one call — simpler
// for the Owner's UI (a full grid of checkboxes submitted together) than
// toggling individual rows one request at a time.
export async function setRoleResources(tenantId: string, role: UserRole, resources: Resource[]): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    await tx.rolePermission.deleteMany({ where: { tenantId, role } });
    if (resources.length > 0) {
      await tx.rolePermission.createMany({
        data: resources.map((resource) => ({ tenantId, role, resource })),
      });
    }
  });
  invalidatePermissionCache(tenantId);
}

// Called once per tenant the first time this system needs data for it —
// see seedDefaultPermissions.ts for where this actually gets invoked (new
// tenant creation, and a one-off backfill for tenants that existed before
// this table did).
export async function seedDefaultPermissionsForTenant(tenantId: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.rolePermission.count({ where: { tenantId } });
    if (existing > 0) return;

    const data = (Object.entries(DEFAULT_ROLE_RESOURCES) as [UserRole, Resource[]][]).flatMap(([role, resources]) =>
      resources.map((resource) => ({ tenantId, role, resource })),
    );
    await tx.rolePermission.createMany({ data });
  });
}
