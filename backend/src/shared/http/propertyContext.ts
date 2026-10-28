import type { Request, Response, NextFunction } from "express";
import type { Property } from "@prisma/client";
import { withTenant } from "../db/tenantContext.js";
import type { AuthContext } from "../../modules/auth/authMiddleware.js";
import { accessiblePropertyIds, getActiveBranch, loadAccessSnapshot, setActiveBranch } from "../../modules/permissions/accessSnapshot.js";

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
export function readRequestedPropertyId(req: Request): string | undefined {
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
// Phase 1.1 Security Containment (2026-09-23) — this used to treat "no
// branch assignment on record" (no linked Staff row, or a Staff row whose
// primaryPropertyId is null) the same as "explicitly authorized for every
// branch," alongside the genuine bypassesPermissionChecks case. That was
// C2: a User's *absence* of scope silently became the *broadest possible*
// scope — exactly backwards from fail-closed, and it meant clearing a
// staff member's branch assignment (accidentally or via C2's other half,
// updateStaff) was a privilege escalation, not a restriction. Confirmed
// live against roleCatalog.ts: GM (and every other role except OWNER/
// AI_SERVICE) has bypassesPermissionChecks: false, so the old "no
// assignment -> unrestricted" branch was never actually GM's *intended*
// authority, just this bug's side effect.
//
// The fix keeps three real states instead of two, and removes the
// null-as-wildcard branch entirely:
//   - UNRESTRICTED: role.bypassesPermissionChecks (OWNER, AI_SERVICE) —
//     unchanged, still the only source of explicit org-wide authority.
//   - OWN_BRANCH: a Staff row with a real primaryPropertyId — unchanged.
//   - OWN_BRANCH via single-property auto-resolve: no Staff row, or a
//     Staff row with primaryPropertyId null, AND the tenant has exactly
//     one Property. There is only one candidate branch to mean, so this
//     isn't a wildcard — it's the same safe single-candidate resolution
//     resolveCreatePropertyId (below) already uses for creates. This is
//     what keeps every existing single-property tenant's GM/staff working
//     unchanged after this fix.
//   - NO_ACCESS: no Staff row (or a null-branch Staff row) AND the tenant
//     has 2+ properties. There is no safe branch to resolve to, and no
//     explicit authority says "every branch" either, so this fails
//     closed: attachPropertyContext denies the request outright rather
//     than falling through to undefined/tenant-wide. A tenant on this
//     path needs an admin to actually assign the affected staff member's
//     branch — a real, if inconvenient, operational consequence of
//     closing a real privilege-escalation path. See Phase 1.1 report,
//     sections 12–15, for GM/User-without-Staff semantics and why this is
//     deliberately the narrow, fail-closed choice rather than a new scope
//     model.
export type BranchScopeKind = "UNRESTRICTED" | "OWN_BRANCH" | "NO_ACCESS";

export interface UserBranchScope {
  kind: BranchScopeKind;
  // Convenience booleans mirroring `kind`, kept alongside it so existing
  // callers that only cared about "is this user restricted to one
  // branch" don't have to switch on `kind` themselves.
  restricted: boolean;
  ownPropertyId: string | null;
}

// WP-8C — the PRIMARY role's scope is computed in accessSnapshot.ts (same
// rules as above, unchanged). For a login that also holds branch-scoped role
// assignments, `ownPropertyId` is "the one branch THIS request is confined
// to": once attachPropertyContext has validated the client's branch choice
// against the login's assignments it records that branch, and every
// branch-confined route (staff, audit, media, organization, …) then sees the
// same branch the permission decision used. Without an active branch (e.g. a
// fabricated auth object from an import job) the primary scope is returned
// exactly as before.
export async function getUserBranchScope(auth: AuthContext): Promise<UserBranchScope> {
  const snapshot = await loadAccessSnapshot(auth);
  const base = snapshot.primaryScope;
  if (base.kind === "UNRESTRICTED") return base;
  const active = getActiveBranch(auth);
  if (active && active !== base.ownPropertyId && snapshot.assignments.some((a) => a.propertyId === active)) {
    return { kind: "OWN_BRANCH", restricted: true, ownPropertyId: active };
  }
  return base;
}

export class BranchAccessDeniedError extends Error {}
// Phase 1(b): a login with SEVERAL branches must name the branch it is changing data in.
export class BranchRequiredError extends Error {}
export class NoBranchAssignedError extends Error {}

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
    const snapshot = await loadAccessSnapshot(req.auth);
    const primary = snapshot.primaryScope;
    let effectiveRequested: string | undefined;
    if (primary.kind === "UNRESTRICTED") {
      effectiveRequested = requested;
    } else {
      // WP-8C — a restricted login may operate in its primary branch and in
      // any branch where it holds an ACTIVE role assignment; nowhere else.
      // With no assignments this reduces exactly to the pre-WP-8C rule.
      const allowed = accessiblePropertyIds(snapshot);
      if (allowed.length === 0) throw new NoBranchAssignedError();
      if (requested && !allowed.includes(requested)) throw new BranchAccessDeniedError();
      // No explicit choice. READS default to the primary branch (else the oldest assignment's branch). A WRITE by a login that
      // may operate in several branches is ambiguous and is refused: it must say which branch it is changing. Single-branch
      // logins (every pre-WP-8C login, and legacy or server-generated clients acting for one) are unaffected.
      if (!requested && allowed.length > 1 && !(["GET", "HEAD", "OPTIONS"] as string[]).includes(req.method)) throw new BranchRequiredError();
      effectiveRequested = requested ?? allowed[0];
    }
    const property = await resolveProperty(req.auth.tenantId, effectiveRequested);
    setActiveBranch(req.auth, property?.id);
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
    if (error instanceof BranchRequiredError) {
      res.status(400).json({ error: "Select a branch before making changes.", code: "BRANCH_REQUIRED" });
      return;
    }
    if (error instanceof BranchAccessDeniedError) {
      res.status(403).json({ error: "You don't have access to that branch." });
      return;
    }
    if (error instanceof NoBranchAssignedError) {
      res.status(403).json({ error: "No branch is assigned to your account. Contact an administrator." });
      return;
    }
    next(error); // unexpected (e.g. transient database) errors go to the error handler, not an unhandled rejection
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
      res.status(400).json({ error: "This organization has no properties yet. Create one first." });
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
