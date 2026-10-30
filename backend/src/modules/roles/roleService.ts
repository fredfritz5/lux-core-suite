import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { prisma } from "../../shared/db/prisma.js";
import { lockTenantAuthorization } from "../permissions/permissionService.js";
import { SYSTEM_ROLES } from "./roleCatalog.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";

// Same short-lived in-memory cache shape as permissionService's — getRole
// runs on every permission check now (to look up bypassesPermissionChecks),
// so a DB round-trip per request would add real latency for a value that
// changes rarely.
const CACHE_TTL_MS = 30_000;
interface CachedRole {
  key: string;
  name: string;
  bypassesPermissionChecks: boolean;
  scope: "PLATFORM" | "ORGANIZATION" | "BUSINESS_UNIT";
  businessUnitId: string | null;
}
const cache = new Map<string, { role: CachedRole | null; expiresAt: number }>();

function cacheKey(tenantId: string, key: string) {
  return `${tenantId}:${key}`;
}

export function invalidateRoleCache(tenantId: string): void {
  for (const k of cache.keys()) {
    if (k.startsWith(`${tenantId}:`)) cache.delete(k);
  }
}

// Called once per tenant, the first time this system needs data for it —
// mirrors permissionService.seedDefaultPermissionsForTenant's idempotent
// guard exactly. Every tenant gets the same 9 system roles as real rows;
// a role that already exists (re-run, or a race with signup) is left alone.
export async function seedSystemRolesForTenant(tenantId: string, existingTx?: Prisma.TransactionClient): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.role.count({ where: { tenantId } });
    if (existing > 0) return;

    await tx.role.createMany({
      data: SYSTEM_ROLES.map((r) => ({
        tenantId,
        key: r.key,
        name: r.name,
        scope: "ORGANIZATION",
        isSystem: true,
        bypassesPermissionChecks: r.bypassesPermissionChecks,
      })),
    });
  }, existingTx, { timeout: 30_000, maxWait: 15_000 });
}

// The lookup permission checks and role validation actually call — cached,
// since hasPermission calls this on every gated request now.
export async function getRole(tenantId: string, key: string): Promise<CachedRole | null> {
  const cacheK = cacheKey(tenantId, key);
  const cached = cache.get(cacheK);
  if (cached && cached.expiresAt > Date.now()) return cached.role;

  const row = await withTenant(tenantId, (tx) =>
    tx.role.findUnique({ where: { tenantId_key: { tenantId, key } }, select: { key: true, name: true, bypassesPermissionChecks: true, scope: true, businessUnitId: true } }),
  );
  cache.set(cacheK, { role: row, expiresAt: Date.now() + CACHE_TTL_MS });
  return row;
}

export async function listRolesForTenant(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.role.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" } }));
}

export class RoleAlreadyExistsError extends Error {}

// Proves custom roles are real without needing a management UI this phase —
// a future Business Unit (or an Owner, once there's a UI for it) can
// register a role like "Spa Therapist" as a plain insert, no migration.
export async function createCustomRole(
  tenantId: string,
  input: { key: string; name: string; scope: "ORGANIZATION" | "BUSINESS_UNIT"; businessUnitId?: string },
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.role.findUnique({ where: { tenantId_key: { tenantId, key: input.key } } });
    if (existing) throw new RoleAlreadyExistsError(input.key);

    const role = await tx.role.create({
      data: {
        tenantId,
        key: input.key,
        name: input.name,
        scope: input.scope,
        businessUnitId: input.businessUnitId,
        isSystem: false,
        bypassesPermissionChecks: false,
      },
    });
    // WP-8B — tenant-level administrative event (Owner-only visibility).
    await recordAuditEvent(tx, tenantId, {
      action: "role.created",
      resourceType: "role",
      resourceId: role.key,
      propertyId: null,
      businessUnitId: role.businessUnitId,
      changes: [
        { field: "key", to: role.key },
        { field: "name", to: role.name },
        { field: "scope", to: role.scope },
      ],
    });
    invalidateRoleCache(tenantId);
    return role;
  });
}

// ---------------------------------------------------------------------
// P1 (Owner workspace) — custom-role administration beyond creation.
//
// Only CUSTOM roles (isSystem = false) can be renamed or deleted. System
// roles are seeded, referenced by default grants and by the capability
// landing tests, and their keys are what existing logins hold — renaming
// them is a product decision this phase does not make.
//
// The key is immutable: User.role and RolePermission.role store the key
// as a plain string (no FK), so changing it would silently orphan every
// login and grant that refers to it. Only the display name changes.
//
// Delete is refused while any login still holds the role: deleting it
// would leave those users with a role key that resolves to nothing (they
// would be locked out on their next request, with no audit trail of why).
// The Owner must first move those people to another role.
export class RoleNotFoundError extends Error {}
export class SystemRoleImmutableError extends Error {}
export class RoleInUseError extends Error {
  constructor(public readonly holders: number) {
    super(`This role is still assigned to ${holders} login${holders === 1 ? "" : "s"}. Move them to another role first.`);
  }
}

export async function renameCustomRole(tenantId: string, key: string, name: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.role.findUnique({ where: { tenantId_key: { tenantId, key } } });
    if (!existing) throw new RoleNotFoundError(key);
    if (existing.isSystem || existing.bypassesPermissionChecks) throw new SystemRoleImmutableError(key);
    if (existing.name === name) return existing;
    const role = await tx.role.update({ where: { id: existing.id }, data: { name } });
    await recordAuditEvent(tx, tenantId, {
      action: "role.updated",
      resourceType: "role",
      resourceId: role.key,
      propertyId: null,
      businessUnitId: role.businessUnitId,
      changes: [{ field: "name", from: existing.name, to: role.name }],
    });
    invalidateRoleCache(tenantId);
    return role;
  });
}

// Users are not tenant-RLS rows (see schema.prisma User), so this counts
// with an explicit tenantId filter — the same pattern authService uses.
export async function countRoleHolders(tenantId: string): Promise<Map<string, number>> {
  const grouped = await prisma.user.groupBy({ by: ["role"], where: { tenantId }, _count: { _all: true } });
  return new Map(grouped.map((g) => [g.role, g._count._all]));
}

// Runs under the WP-8A1 tenant authorization lock, the same lock
// grantSystemAccess and setRoleResources take, so a concurrent access
// grant cannot hand out this role between the "no holders" check and the
// delete (the grant re-reads the role inside the same lock and would get
// "role not found" instead of a dangling role key).
export async function deleteCustomRole(tenantId: string, key: string) {
  return withTenant(tenantId, async (tx) => {
    await lockTenantAuthorization(tx, tenantId);
    const existing = await tx.role.findUnique({ where: { tenantId_key: { tenantId, key } } });
    if (!existing) throw new RoleNotFoundError(key);
    if (existing.isSystem || existing.bypassesPermissionChecks) throw new SystemRoleImmutableError(key);
    const holders = await tx.user.count({ where: { tenantId, role: key } });
    if (holders > 0) throw new RoleInUseError(holders);
    // WP-8C — a role still held through an ACTIVE assignment is in use too.
    const assigned = await tx.userRoleAssignment.count({ where: { tenantId, roleKey: key, status: "ACTIVE" } });
    if (assigned > 0) throw new RoleInUseError(assigned);
    const grants = await tx.rolePermission.findMany({ where: { tenantId, role: key }, select: { resource: true } });
    await tx.rolePermission.deleteMany({ where: { tenantId, role: key } });
    await tx.role.delete({ where: { id: existing.id } });
    await recordAuditEvent(tx, tenantId, {
      action: "role.deleted",
      resourceType: "role",
      resourceId: key,
      propertyId: null,
      businessUnitId: existing.businessUnitId,
      changes: [{ field: "name", from: existing.name }],
      metadata: { removedPermissions: grants.map((g) => g.resource).sort() },
    });
    invalidateRoleCache(tenantId);
  });
}
