import type { Request, Response, NextFunction } from "express";
import type { Property } from "@prisma/client";
import { withTenant } from "../db/tenantContext.js";
import { getRole } from "../../modules/roles/roleService.js";
import type { AuthContext } from "../../modules/auth/authMiddleware.js";

// Phase C — the reusable check behind "Current Property Context": a route
// that accepts an optional ?propertyId=/body propertyId must never trust it
// blindly (a signed-in Owner of Tenant A could otherwise pass Tenant B's
// propertyId and read/act on data that isn't theirs). This resolves the
// given id against the requesting tenant's own properties via withTenant
// (real RLS, not an application-layer id-prefix check), returning it only
// if it actually belongs to that tenant.
export class PropertyNotFoundError extends Error {}

// Phase D1 — the record-vs-context check behind every object-level
// GET/PATCH/DELETE fix below. Thrown by assertPropertyContextMatch, always
// caught and turned into a 404 by the route (never a 403) — same "don't
// leak existence" reasoning PropertyNotFoundError already followed.
export class PropertyMismatchError extends Error {}

// The full row, not just the id — attachPropertyContext (below) needs this
// to populate PropertyContext.property without a second query. Shares the
// same tenant-verified lookup resolvePropertyContext already used, so this
// is genuinely an extension of that function, not a second implementation
// of the same check.
async function resolveProperty(tenantId: string, propertyId: string | undefined): Promise<Property | undefined> {
  if (!propertyId) return undefined;
  const property = await withTenant(tenantId, (tx) => tx.property.findFirst({ where: { id: propertyId, tenantId } }));
  if (!property) throw new PropertyNotFoundError(propertyId);
  return property;
}

// Undefined propertyId in, undefined out — every call site's "no property
// selected, use tenant-wide behavior" path stays a no-op through this
// helper, so callers don't need their own separate undefined-check branch.
export async function resolvePropertyContext(tenantId: string, propertyId: string | undefined): Promise<string | undefined> {
  const property = await resolveProperty(tenantId, propertyId);
  return property?.id;
}

// Phase D1 — the canonical "Current Property Context" the whole backend
// composes into its authorization chain (Subscription -> Entitlement ->
// Installation -> Property Context -> Role/Permission -> operational
// data). propertyId undefined means "tenant-wide / All properties" — a
// legitimate, deliberate state (an Owner reviewing the whole
// organization), not an error and not something object-level checks
// enforce against (see assertPropertyContextMatch).
export interface PropertyContext {
  tenantId: string;
  userId: string;
  role: string;
  propertyId: string | undefined;
  property: Property | undefined;
}

declare global {
  namespace Express {
    interface Request {
      propertyContext?: PropertyContext;
    }
  }
}

// Reads a client-supplied propertyId from every place this codebase's
// conventions send one, in precedence order: explicit query string (list
// routes' existing ?propertyId= convention), explicit JSON body (create
// routes' existing convention), then the ambient x-property-id header —
// the same "read persisted client state, attach on every request as a
// header, resolve server-side" pattern client.ts already uses for
// x-tenant-slug (see client.ts's request()). The header is what makes
// object-level GET/PATCH/DELETE routes property-aware without every one
// of them needing its own explicit propertyId param: the frontend's
// PropertyProvider already persists the current selection; client.ts
// attaches it to literally every request once, here, rather than every
// individual mutate() call site needing to remember to pass it — the
// mechanical alternative would be dozens of near-identical edits with a
// much higher chance of silently missing one. Explicit query/body still
// wins when a caller genuinely means something more specific than "my
// currently selected property" (e.g. an Owner filtering a report to a
// property that isn't the one selected in the switcher).
function readRequestedPropertyId(req: Request): string | undefined {
  const fromQuery = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
  const fromBody = req.body && typeof req.body.propertyId === "string" ? req.body.propertyId : undefined;
  const fromHeader = typeof req.headers["x-property-id"] === "string" ? req.headers["x-property-id"] : undefined;
  return fromQuery || fromBody || fromHeader || undefined;
}

// Branch Isolation fix — until now, resolveProperty/attachPropertyContext
// proved a client-supplied propertyId belongs to the caller's TENANT, never
// that it belongs to the caller's own BRANCH. Any authenticated user of any
// role could set x-property-id/?propertyId= to a different branch in the
// same tenant and be trusted. This is the actual authorization decision
// that closes that gap: does this user get to say which branch they're
// operating in, or is it fixed to their own assignment?
//
// A user is "unrestricted" (may request any branch in the tenant, or none
// at all for tenant-wide/"All properties") in exactly two cases:
//   - their Role bypasses permission checks entirely (OWNER, AI_SERVICE) —
//     the existing, unchanged meaning of that flag; or
//   - they have no branch assignment on record (no linked Staff row, or a
//     Staff row whose primaryPropertyId is null — "floating"/portfolio
//     staff, the same null-means-tenant-wide convention already used by
//     assertPropertyContextMatch and the Spa/Gym/Transportation
//     linkXToStaff property-match checks). This is deliberately the
//     default for every pre-existing tenant: GM was seeded with every
//     operational resource and no primaryPropertyId is set by any
//     existing flow, so this fix is additive — nothing that currently
//     works for GM/Owner stops working. It only starts enforcing once a
//     manager actually assigns a specific staff member's Staff record to
//     one branch.
// Otherwise the user is "restricted" to exactly the one branch on their
// Staff.primaryPropertyId, full stop — a client-supplied propertyId that
// disagrees is rejected outright rather than silently overridden, so a
// stale/misconfigured frontend surfaces immediately instead of quietly
// scoping to the wrong (or right, by luck) branch.
export interface UserBranchScope {
  restricted: boolean;
  ownPropertyId: string | null;
}

export async function getUserBranchScope(auth: AuthContext): Promise<UserBranchScope> {
  const role = await getRole(auth.tenantId, auth.role);
  if (role?.bypassesPermissionChecks) return { restricted: false, ownPropertyId: null };

  const staff = await withTenant(auth.tenantId, (tx) =>
    tx.staff.findFirst({ where: { userId: auth.userId }, select: { primaryPropertyId: true } }),
  );
  if (!staff?.primaryPropertyId) return { restricted: false, ownPropertyId: null };
  return { restricted: true, ownPropertyId: staff.primaryPropertyId };
}

export class BranchAccessDeniedError extends Error {}

// Must run after requireAuth. Resolves and validates the request's
// propertyId exactly once per request, attaches it as req.propertyContext,
// and 404s immediately (never leaking whether a foreign-tenant property
// exists) if an invalid one was supplied. Downstream middleware
// (requireBusinessUnit) and route handlers both read req.propertyContext
// instead of re-deriving it — see businessUnitMiddleware.ts and every
// module updated this phase for D1's object-level fix.
//
// Now also the enforcement point for branch isolation (see
// getUserBranchScope above): a restricted user's requested propertyId is
// checked against their own branch assignment before anything else, and
// forced to it when the client didn't send one at all — every downstream
// object-level check (assertPropertyContextMatch) and every "propertyId
// undefined = tenant-wide" query inherits this automatically, since they
// all key off req.propertyContext.propertyId.
export async function attachPropertyContext(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.auth) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  try {
    const requested = readRequestedPropertyId(req);
    const scope = await getUserBranchScope(req.auth);
    if (scope.restricted && requested && requested !== scope.ownPropertyId) {
      throw new BranchAccessDeniedError();
    }
    const effectiveRequested = scope.restricted ? scope.ownPropertyId ?? undefined : requested;
    const property = await resolveProperty(req.auth.tenantId, effectiveRequested);
    req.propertyContext = {
      tenantId: req.auth.tenantId,
      userId: req.auth.userId,
      role: req.auth.role,
      propertyId: property?.id,
      property,
    };
    next();
  } catch (error) {
    if (error instanceof PropertyNotFoundError) {
      res.status(404).json({ error: "Property not found" });
      return;
    }
    if (error instanceof BranchAccessDeniedError) {
      res.status(403).json({ error: "You don't have access to that branch." });
      return;
    }
    throw error;
  }
}

// Phase D2 — the gap this closes: PropertySwitcher (frontend) renders
// nothing for a tenant with 0 or 1 properties, by design ("don't make
// single-property UI unnecessarily complicated," Phase C) — so a
// single-property tenant's client.ts never has a selection to attach as
// the x-property-id header at all. That's fine for every D1 use of
// Property Context (undefined there legitimately means "tenant-wide/all
// properties, don't filter"), but Business Unit catalog rows created in
// D2 have a mandatory propertyId — "no property given" can't just mean
// "leave it unset." Call this from a create route, after
// attachPropertyContext, instead of reading req.propertyContext.propertyId
// directly: explicit context wins if present; otherwise this resolves
// the tenant's sole Property automatically (safe — there's only one
// candidate, nothing to guess); a tenant with zero or 2+ properties and
// no explicit selection gets a clear error instead of a silent guess.
export class NoPropertySelectedError extends Error {}
export class AmbiguousPropertySelectionError extends Error {}

export async function resolveCreatePropertyId(tenantId: string, explicitPropertyId: string | undefined): Promise<string> {
  if (explicitPropertyId) return explicitPropertyId;

  const properties = await withTenant(tenantId, (tx) => tx.property.findMany({ select: { id: true } }));
  if (properties.length === 0) throw new NoPropertySelectedError();
  if (properties.length > 1) throw new AmbiguousPropertySelectionError();
  return properties[0].id;
}

// The route-layer wrapper every Business Unit's create routes share —
// resolves the Property a new record belongs to and writes the 400
// response itself on failure, so a route handler's own body stays a
// two-line "resolve, bail if undefined" instead of repeating the same
// try/catch in all 9 units' route files.
export async function resolvePropertyOrRespond(req: Request, res: Response): Promise<string | undefined> {
  if (!req.auth) {
    res.status(401).json({ error: "Not authenticated" });
    return undefined;
  }
  try {
    return await resolveCreatePropertyId(req.auth.tenantId, req.propertyContext?.propertyId);
  } catch (error) {
    if (error instanceof NoPropertySelectedError) {
      res.status(400).json({ error: "This organization has no properties yet — create one first." });
      return undefined;
    }
    if (error instanceof AmbiguousPropertySelectionError) {
      res.status(400).json({ error: "Select a property before creating this." });
      return undefined;
    }
    throw error;
  }
}

// The object-level guard: does this already-tenant-scoped record actually
// belong to the property the request says it's currently operating
// against? Two deliberate no-ops, both load-bearing:
//   - contextPropertyId undefined ("All properties" / no property
//     supplied) enforces nothing — an Owner reviewing the whole tenant, or
//     any caller that hasn't been updated to send a current property yet,
//     keeps working exactly as before. This is what makes the fix
//     additive rather than a breaking change for every existing tenant.
//   - recordPropertyId null/undefined (a tenant-wide-only entity, e.g.
//     today's 9 Business Units' catalog data before Phase D2) has nothing
//     to check against yet — enforced once D2 gives it a real propertyId.
// Only a genuine mismatch (both present, different) throws — the one case
// that is the actual IDOR this phase exists to close.
export function assertPropertyContextMatch(recordPropertyId: string | null | undefined, contextPropertyId: string | undefined): void {
  if (!contextPropertyId) return;
  if (!recordPropertyId) return;
  if (recordPropertyId !== contextPropertyId) {
    throw new PropertyMismatchError();
  }
}
