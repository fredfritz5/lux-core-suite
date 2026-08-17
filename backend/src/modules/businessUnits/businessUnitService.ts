import type { Prisma, BusinessUnitInstallationStatus } from "@prisma/client";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { BUSINESS_UNITS } from "./registry.js";
import type { BusinessUnitDefinition } from "./businessUnitContract.js";

// Same short-lived in-memory cache shape as permissionService's — this
// runs on every request into an Accommodation (or future unit) route via
// requireBusinessUnit, so a DB round-trip per request would add real
// latency for a value that changes rarely (an Owner installing/toggling a
// unit, not a per-request thing).
const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { installed: boolean; status: BusinessUnitInstallationStatus | null; expiresAt: number }>();

function cacheKey(tenantId: string, businessUnitId: string) {
  return `${tenantId}:${businessUnitId}`;
}

export function invalidateBusinessUnitCache(tenantId: string): void {
  for (const key of cache.keys()) {
    if (key.startsWith(`${tenantId}:`)) cache.delete(key);
  }
}

function findDefinition(businessUnitId: string): BusinessUnitDefinition | undefined {
  return BUSINESS_UNITS.find((u) => u.id === businessUnitId);
}

// The check requireBusinessUnit actually calls. A unit that isn't even in
// the registry (typo'd id, or removed) is never active — this is the only
// place code + data cross-check each other. SUSPENDED and DISABLED both
// fail this the same way; see the BusinessUnitInstallationStatus enum's
// own doc comment in schema.prisma for why they're still distinct values.
export async function isBusinessUnitActive(tenantId: string, businessUnitId: string): Promise<boolean> {
  if (!findDefinition(businessUnitId)) return false;

  const key = cacheKey(tenantId, businessUnitId);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.status === "ACTIVE";

  const row = await withTenant(tenantId, (tx) =>
    tx.businessUnitInstallation.findUnique({ where: { tenantId_businessUnitId: { tenantId, businessUnitId } } }),
  );
  const installed = row !== null;
  const status = row?.status ?? null;
  cache.set(key, { installed, status, expiresAt: Date.now() + CACHE_TTL_MS });
  return status === "ACTIVE";
}

// The full catalog — every registered unit's metadata, no install-state
// filtering. Used by Super Admin / Owner-facing "what could I install."
export function listCatalog(): BusinessUnitDefinition[] {
  return BUSINESS_UNITS;
}

// What this tenant actually has, merged with registry metadata, regardless
// of status — a SUSPENDED/DISABLED unit still shows here (a future "manage
// my organization's units" settings page needs to see it to re-activate
// it), it just won't come back from listActiveForNav. Units with no
// BusinessUnitInstallation row at all are simply absent (never installed).
export async function listInstalled(tenantId: string) {
  const rows = await withTenant(tenantId, (tx) =>
    tx.businessUnitInstallation.findMany({ where: { tenantId } }),
  );
  return rows
    .map((row) => {
      const definition = findDefinition(row.businessUnitId);
      if (!definition) return null;
      return { ...definition, status: row.status, installedAt: row.installedAt };
    })
    .filter((u): u is BusinessUnitDefinition & { status: BusinessUnitInstallationStatus; installedAt: Date } => u !== null);
}

// What GET /my-business-units actually returns — only ACTIVE units. A
// SUSPENDED or DISABLED unit's nav entries must disappear exactly like a
// never-installed one, since its routes 403 either way; enforced here so
// every consumer (frontend nav merge, guest portal) gets it for free
// rather than each having to re-filter by status itself.
export async function listActiveForNav(tenantId: string) {
  const installed = await listInstalled(tenantId);
  return installed.filter((u) => u.status === "ACTIVE");
}

export class BusinessUnitNotFoundError extends Error {}
export class BusinessUnitAlreadyInstalledError extends Error {}

export async function installUnit(
  tenantId: string,
  businessUnitId: string,
  initialStatus: BusinessUnitInstallationStatus = "ACTIVE",
  existingTx?: Prisma.TransactionClient,
): Promise<void> {
  if (!findDefinition(businessUnitId)) throw new BusinessUnitNotFoundError(businessUnitId);

  await withTenant(tenantId, async (tx) => {
    const existing = await tx.businessUnitInstallation.findUnique({
      where: { tenantId_businessUnitId: { tenantId, businessUnitId } },
    });
    if (existing) throw new BusinessUnitAlreadyInstalledError(businessUnitId);
    await tx.businessUnitInstallation.create({ data: { tenantId, businessUnitId, status: initialStatus } });
  }, existingTx);
  invalidateBusinessUnitCache(tenantId);
}

export async function setStatus(tenantId: string, businessUnitId: string, status: BusinessUnitInstallationStatus): Promise<void> {
  if (!findDefinition(businessUnitId)) throw new BusinessUnitNotFoundError(businessUnitId);

  await withTenant(tenantId, (tx) =>
    tx.businessUnitInstallation.update({
      where: { tenantId_businessUnitId: { tenantId, businessUnitId } },
      data: { status },
    }),
  );
  invalidateBusinessUnitCache(tenantId);
}

// The settings Json bag — a generic config store per (tenant, business
// unit), with no per-unit schema validation this phase. "Business Units
// should support configuration without changing the core schema every time
// a module gains a setting" — the mechanism (arbitrary JSON per
// installation) is the deliverable; per-unit typed config is future work
// once a real Business Unit exists to need it.
export async function getConfig(tenantId: string, businessUnitId: string): Promise<Record<string, unknown> | null> {
  if (!findDefinition(businessUnitId)) throw new BusinessUnitNotFoundError(businessUnitId);
  const row = await withTenant(tenantId, (tx) =>
    tx.businessUnitInstallation.findUnique({ where: { tenantId_businessUnitId: { tenantId, businessUnitId } }, select: { settings: true } }),
  );
  return (row?.settings as Record<string, unknown> | null) ?? null;
}

export async function setConfig(tenantId: string, businessUnitId: string, settings: Record<string, unknown>): Promise<void> {
  if (!findDefinition(businessUnitId)) throw new BusinessUnitNotFoundError(businessUnitId);
  await withTenant(tenantId, (tx) =>
    tx.businessUnitInstallation.update({
      where: { tenantId_businessUnitId: { tenantId, businessUnitId } },
      data: { settings: settings as Prisma.InputJsonValue },
    }),
  );
}

// Cross-tenant listing for the Super Admin panel. business_unit_installations
// has real RLS like every other tenant-owned table (no bypass, super admin
// included) — only `tenants` itself is unscoped, so this has to fetch the
// tenant list plain, then go through withTenant() once per tenant, the
// exact same shape as GET /super-admin/tenants's per-tenant stats.
export async function listAllInstallationsForSuperAdmin() {
  const tenants = await prisma.tenant.findMany({ select: { id: true, name: true, slug: true } });

  const perTenant = await Promise.all(
    tenants.map(async (tenant) => {
      const installations = await withTenant(tenant.id, (tx) =>
        tx.businessUnitInstallation.findMany({ where: { tenantId: tenant.id } }),
      );
      return installations.map((row) => ({ ...row, tenant }));
    }),
  );

  return perTenant.flat();
}
