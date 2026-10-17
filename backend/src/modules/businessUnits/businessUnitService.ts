import type { Prisma, BusinessUnitInstallationStatus } from "@prisma/client";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { BUSINESS_UNITS } from "./registry.js";
import type { BusinessUnitDefinition } from "./businessUnitContract.js";
import { listEntitledBusinessUnitIds } from "../subscriptions/subscriptionService.js";

// Same short-lived in-memory cache shape as permissionService's — this
// runs on every request into an Accommodation (or future unit) route via
// requireBusinessUnit, so a DB round-trip per request would add real
// latency for a value that changes rarely (an Owner installing/toggling a
// unit, not a per-request thing).
const CACHE_TTL_MS = 30_000;
const cache = new Map<string, { installed: boolean; status: BusinessUnitInstallationStatus | null; expiresAt: number }>();

function cacheKey(tenantId: string, businessUnitId: string, propertyId?: string) {
  return `${tenantId}:${businessUnitId}:${propertyId ?? ""}`;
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
//
// propertyId follows the strict two-mode model documented on
// BusinessUnitInstallation in schema.prisma: omitted (or not passed) means
// "check the tenant-wide install" (today's only behavior, unchanged — no
// caller passes a propertyId yet, so this function is 100% backward
// compatible). Passed means "check ONLY the install scoped to that exact
// property" — deliberately no fallback to a tenant-wide row, since a
// fallback would silently leak a tenant-wide unit into a property that was
// never actually given it, breaking the "Property A has Spa, Property B
// doesn't" case the two-mode model exists to support. Wiring real
// request-time property context into requireBusinessUnit/gateRouter is
// follow-up work (Navigation phase) — this parameter exists so that
// follow-up doesn't need another signature change.
export async function isBusinessUnitActive(tenantId: string, businessUnitId: string, propertyId?: string): Promise<boolean> {
  if (!findDefinition(businessUnitId)) return false;

  const key = cacheKey(tenantId, businessUnitId, propertyId);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.status === "ACTIVE";

  // findFirst + a plain equality filter, not findUnique with the compound
  // key — Prisma's generated compound-unique input type requires a
  // concrete (non-null) value for every field in the key, even though the
  // propertyId column itself is nullable at the DB level. The regular
  // where-filter form below has no such restriction: `propertyId: null`
  // matches exactly the tenant-wide row, same result, just not through the
  // compound-unique shortcut. The underlying unique indexes (see the
  // Platform Consolidation migration) still guarantee at most one match.
  const row = await withTenant(tenantId, (tx) =>
    tx.businessUnitInstallation.findFirst({
      where: { tenantId, businessUnitId, propertyId: propertyId ?? null },
    }),
  );
  const installed = row !== null;
  const status = row?.status ?? null;
  cache.set(key, { installed, status, expiresAt: Date.now() + CACHE_TTL_MS });
  return status === "ACTIVE";
}

// Phase D1 — the check requireBusinessUnit/gateRouter actually needs,
// distinct from isBusinessUnitActive's deliberately strict single-mode
// semantics above. A route request has to accept EITHER install mode as
// valid ("is this unit usable right now, at whichever property this
// request is operating against") — the strict function alone broke every
// property-scoped-only install: calling it with no propertyId only ever
// checks the tenant-wide row, so a unit installed exclusively at one
// property 403'd on every one of its own operational routes even though
// GET /my-business-units?propertyId=X correctly showed it as active. This
// composes the existing strict check twice (cheap — both hit the same
// 30s cache) rather than duplicating its query logic.
export async function isBusinessUnitActiveForRequest(tenantId: string, businessUnitId: string, propertyId?: string): Promise<boolean> {
  if (!propertyId) return isBusinessUnitActive(tenantId, businessUnitId);
  const [tenantWide, atThisProperty] = await Promise.all([
    isBusinessUnitActive(tenantId, businessUnitId),
    isBusinessUnitActive(tenantId, businessUnitId, propertyId),
  ]);
  return tenantWide || atThisProperty;
}

// EPIC1 gap-closure — a third, genuinely distinct mode neither function
// above covers: "is this active for ANY branch of this tenant," for the
// one class of caller that has no propertyId to give and never will —
// a pre-authentication gate (guestPortalAccessMiddleware.ts's
// requirePublicPortalAccess, gating POST /guest-auth/login itself)
// where there's no guest/reservation identity yet to derive a property
// from. isBusinessUnitActiveForRequest(tenantId, businessUnitId) with no
// propertyId collapses to isBusinessUnitActive's strict tenant-wide-only
// check (see its own `if (!propertyId)` branch above) — so a tenant with
// Accommodation installed only at specific properties, never tenant-wide,
// could never log a single guest in at all, even though the portal
// genuinely works once authenticated (requireGuestPortalAccess, which
// does have a reservation to resolve a real propertyId from, already
// gets this right). This is the coarse "does this organization offer a
// guest portal in any form" question the pre-login gate actually needs
// to ask — the finer "at this guest's specific branch" question is
// already correctly asked afterward, once we know who's logging in.
export async function isBusinessUnitActiveAnywhere(tenantId: string, businessUnitId: string): Promise<boolean> {
  if (!findDefinition(businessUnitId)) return false;
  const row = await withTenant(tenantId, (tx) =>
    tx.businessUnitInstallation.findFirst({
      where: { tenantId, businessUnitId, status: "ACTIVE" },
    }),
  );
  return row !== null;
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
//
// propertyId, when given, is deliberately more permissive than
// isBusinessUnitActive's strict two-mode check: it returns rows scoped to
// that property OR installed tenant-wide, each still carrying its own
// propertyId so a caller (Super Admin's listing today) can tell "installed
// here specifically" apart from "installed tenant-wide." This is an
// informational listing, not a gate — merging the two here doesn't create
// the isolation problem isBusinessUnitActive's strictness exists to avoid.
export async function listInstalled(tenantId: string, propertyId?: string) {
  const rows = await withTenant(tenantId, (tx) =>
    tx.businessUnitInstallation.findMany({
      where: propertyId ? { tenantId, OR: [{ propertyId }, { propertyId: null }] } : { tenantId },
    }),
  );
  return rows
    .map((row) => {
      const definition = findDefinition(row.businessUnitId);
      if (!definition) return null;
      return { ...definition, status: row.status, installedAt: row.installedAt, propertyId: row.propertyId };
    })
    .filter(
      (u): u is BusinessUnitDefinition & { status: BusinessUnitInstallationStatus; installedAt: Date; propertyId: string | null } =>
        u !== null,
    );
}

// What GET /my-business-units actually returns — only ACTIVE units. A
// SUSPENDED or DISABLED unit's nav entries must disappear exactly like a
// never-installed one, since its routes 403 either way; enforced here so
// every consumer (frontend nav merge, guest portal) gets it for free
// rather than each having to re-filter by status itself.
// Also filters by entitlement, not just installation status — a
// downgraded org's nav shouldn't show a unit it's no longer entitled to
// even if a stale ACTIVE installation row exists. null from
// listEntitledBusinessUnitIds means "no Subscription row, grandfathered"
// (see subscriptionService.ts), so every pre-existing tenant's nav is
// completely unaffected by this change.
// propertyId, when given, reuses listInstalled's existing permissive
// semantics (a property-scoped install at exactly that property, OR a
// tenant-wide install) — the right behavior for nav: Property A's sidebar
// should show both what's installed everywhere AND what's installed only
// at Property A, never Property B's own property-scoped units. Omitted,
// this keeps returning every ACTIVE+entitled install regardless of
// property scope — today's behavior, unchanged for every existing caller.
export async function listActiveForNav(tenantId: string, propertyId?: string) {
  const installed = await listInstalled(tenantId, propertyId);
  const active = installed.filter((u) => u.status === "ACTIVE");
  const entitledIds = await listEntitledBusinessUnitIds(tenantId);
  if (entitledIds === null) return active;
  return active.filter((u) => entitledIds.has(u.id));
}

export class BusinessUnitNotFoundError extends Error {}
export class BusinessUnitAlreadyInstalledError extends Error {}

// propertyId omitted installs tenant-wide (every existing call site's
// behavior, unchanged); passed installs scoped to exactly that property.
// See the strict two-mode model documented on isBusinessUnitActive above.
export async function installUnit(
  tenantId: string,
  businessUnitId: string,
  initialStatus: BusinessUnitInstallationStatus = "ACTIVE",
  existingTx?: Prisma.TransactionClient,
  propertyId?: string,
): Promise<void> {
  if (!findDefinition(businessUnitId)) throw new BusinessUnitNotFoundError(businessUnitId);

  await withTenant(tenantId, async (tx) => {
    const existing = await tx.businessUnitInstallation.findFirst({
      where: { tenantId, businessUnitId, propertyId: propertyId ?? null },
    });
    if (existing) throw new BusinessUnitAlreadyInstalledError(businessUnitId);
    await tx.businessUnitInstallation.create({ data: { tenantId, businessUnitId, status: initialStatus, propertyId } });
  }, existingTx);
  invalidateBusinessUnitCache(tenantId);
}

export async function setStatus(
  tenantId: string,
  businessUnitId: string,
  status: BusinessUnitInstallationStatus,
  propertyId?: string,
  existingTx?: Prisma.TransactionClient,
): Promise<{ previousStatus: BusinessUnitInstallationStatus | null; updated: number }> {
  if (!findDefinition(businessUnitId)) throw new BusinessUnitNotFoundError(businessUnitId);

  // updateMany + a plain equality filter, not update with the compound
  // key — see isBusinessUnitActive's comment on why findUnique/update
  // can't take a null propertyId directly. The unique indexes still
  // guarantee this matches at most one row.
  const result = await withTenant(
    tenantId,
    async (tx) => {
      const before = await tx.businessUnitInstallation.findFirst({
        where: { tenantId, businessUnitId, propertyId: propertyId ?? null },
        select: { status: true },
      });
      const { count } = await tx.businessUnitInstallation.updateMany({
        where: { tenantId, businessUnitId, propertyId: propertyId ?? null },
        data: { status },
      });
      return { previousStatus: before?.status ?? null, updated: count };
    },
    existingTx,
  );
  invalidateBusinessUnitCache(tenantId);
  return result;
}

// The settings Json bag — a generic config store per (tenant, business
// unit), with no per-unit schema validation this phase. "Business Units
// should support configuration without changing the core schema every time
// a module gains a setting" — the mechanism (arbitrary JSON per
// installation) is the deliverable; per-unit typed config is future work
// once a real Business Unit exists to need it.
export async function getConfig(tenantId: string, businessUnitId: string, propertyId?: string): Promise<Record<string, unknown> | null> {
  if (!findDefinition(businessUnitId)) throw new BusinessUnitNotFoundError(businessUnitId);
  const row = await withTenant(tenantId, (tx) =>
    tx.businessUnitInstallation.findFirst({
      where: { tenantId, businessUnitId, propertyId: propertyId ?? null },
      select: { settings: true },
    }),
  );
  return (row?.settings as Record<string, unknown> | null) ?? null;
}

export async function setConfig(
  tenantId: string,
  businessUnitId: string,
  settings: Record<string, unknown>,
  propertyId?: string,
): Promise<void> {
  if (!findDefinition(businessUnitId)) throw new BusinessUnitNotFoundError(businessUnitId);
  await withTenant(tenantId, (tx) =>
    tx.businessUnitInstallation.updateMany({
      where: { tenantId, businessUnitId, propertyId: propertyId ?? null },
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
