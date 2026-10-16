import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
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
  }, existingTx);
}

// The lookup permission checks and role validation actually call — cached,
// since hasPermission calls this on every gated request now.
export async function getRole(tenantId: string, key: string): Promise<CachedRole | null> {
  const cacheK = cacheKey(tenantId, key);
  const cached = cache.get(cacheK);
  if (cached && cached.expiresAt > Date.now()) return cached.role;

  const row = await withTenant(tenantId, (tx) =>
    tx.role.findUnique({ where: { tenantId_key: { tenantId, key } }, select: { key: true, name: true, bypassesPermissionChecks: true } }),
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
