import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { RESOURCES, DEFAULT_ROLE_RESOURCES, type Resource } from "./permissionCatalog.js";
import { getRole } from "../roles/roleService.js";

type UserRole = string;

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
// is Owner-only and covers every role at once). A role flagged
// bypassesPermissionChecks (OWNER, AI_SERVICE) gets every resource back —
// was an inline `role === "OWNER" || role === "AI_SERVICE"` string check
// before roles became data-driven, now a real lookup against Role.
export async function getMyResources(tenantId: string, role: UserRole): Promise<Resource[]> {
  const roleRow = await getRole(tenantId, role);
  if (roleRow?.bypassesPermissionChecks) return [...RESOURCES];
  return [...(await getGrantedResources(tenantId, role))] as Resource[];
}

export async function hasPermission(tenantId: string, role: UserRole, resource: Resource): Promise<boolean> {
  // A role flagged bypassesPermissionChecks (OWNER, AI_SERVICE) is never
  // checked against the table at all — an Owner can never lock themselves
  // out by misconfiguring their own permissions, and AI_SERVICE isn't a
  // human staff member an Owner configures here, so it stays out of the
  // grid entirely.
  const roleRow = await getRole(tenantId, role);
  if (roleRow?.bypassesPermissionChecks) return true;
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
// see tenantRoutes.ts's POST /tenants for where this actually gets invoked.
// Accepts an optional existingTx so signup can run this as part of its own
// single all-or-nothing transaction (see withTenant's own doc comment).
export async function seedDefaultPermissionsForTenant(tenantId: string, existingTx?: Prisma.TransactionClient): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.rolePermission.count({ where: { tenantId } });
    if (existing > 0) return;

    const data = (Object.entries(DEFAULT_ROLE_RESOURCES) as [string, Resource[]][]).flatMap(([role, resources]) =>
      resources.map((resource) => ({ tenantId, role, resource })),
    );
    await tx.rolePermission.createMany({ data });
  }, existingTx);
}
