import type { AuthContext } from "../auth/authMiddleware.js";
import type { UserBranchScope } from "../../shared/http/propertyContext.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { getRole } from "../roles/roleService.js";

// WP-8C — the ONE per-request description of "what authority does this login
// hold, and where". It is loaded at most once per request (memoized on the
// request's own AuthContext object, which requireAuth creates fresh for every
// request) and deliberately NOT cached across requests: assignments are
// authorization state, so a revocation must be visible to the very next
// protected request. Role GRANTS are cached by permissionService exactly as
// before (30 s, invalidated in-process on change); only the small assignment
// list is read live.
//
// Staff != User, Position != Role: nothing here reads Staff.jobTitle or a
// Position. The only inputs are User.role (the primary, legacy role),
// UserRoleAssignment rows (additional branch-scoped roles) and
// Staff.primaryPropertyId (the primary role's branch).

export interface AssignmentRecord {
  id: string;
  roleKey: string;
  propertyId: string;
  businessUnitId: string | null;
  grantedAt: Date;
}

export interface AccessSnapshot {
  // Where the primary (User.role) role applies — the pre-WP-8C branch scope.
  primaryScope: UserBranchScope;
  // ACTIVE additional assignments, oldest first.
  assignments: AssignmentRecord[];
}

const snapshots = new WeakMap<object, Promise<AccessSnapshot>>();
// The branch this request was validated to operate in (set by
// attachPropertyContext after it checked the client's choice against the
// snapshot). Lets branch-confined routes (staff lists, audit, media, …)
// see the SAME branch the permission decision used, so a permission obtained
// from an assignment at branch B can never be spent against branch A's data.
const activeBranches = new WeakMap<object, string>();

export function setActiveBranch(auth: AuthContext, propertyId: string | undefined): void {
  if (propertyId) activeBranches.set(auth, propertyId);
}

export function getActiveBranch(auth: AuthContext): string | undefined {
  return activeBranches.get(auth);
}

// The pre-WP-8C branch-scope rules, unchanged (see propertyContext.ts for the
// reasoning behind UNRESTRICTED / OWN_BRANCH / NO_ACCESS).
async function computePrimaryScope(auth: AuthContext): Promise<UserBranchScope> {
  const role = await getRole(auth.tenantId, auth.role);
  if (role?.bypassesPermissionChecks) return { kind: "UNRESTRICTED", restricted: false, ownPropertyId: null };

  const staff = await withTenant(auth.tenantId, (tx) =>
    tx.staff.findFirst({ where: { userId: auth.userId }, select: { primaryPropertyId: true } }),
  );
  if (staff?.primaryPropertyId) {
    return { kind: "OWN_BRANCH", restricted: true, ownPropertyId: staff.primaryPropertyId };
  }

  const properties = await withTenant(auth.tenantId, (tx) => tx.property.findMany({ select: { id: true } }));
  if (properties.length === 1) {
    return { kind: "OWN_BRANCH", restricted: true, ownPropertyId: properties[0].id };
  }
  return { kind: "NO_ACCESS", restricted: true, ownPropertyId: null };
}

export function loadAccessSnapshot(auth: AuthContext): Promise<AccessSnapshot> {
  const existing = snapshots.get(auth);
  if (existing) return existing;
  const loaded = (async (): Promise<AccessSnapshot> => {
    // Sequential on purpose: each query opens its own short transaction, and running them in parallel multiplied the
    // connections one request holds at once (found under browser load: pool exhaustion, Prisma P2028).
    const primaryScope = await computePrimaryScope(auth);
    const rows = await withTenant(auth.tenantId, (tx) =>
      tx.userRoleAssignment.findMany({
        where: { tenantId: auth.tenantId, userId: auth.userId, status: "ACTIVE" },
        orderBy: { grantedAt: "asc" },
        select: { id: true, roleKey: true, propertyId: true, businessUnitId: true, grantedAt: true },
      }),
    );
    return { primaryScope, assignments: rows };
  })();
  snapshots.set(auth, loaded);
  // A failed load must not poison the rest of the request with a rejected promise
  // that was already observed: drop it so a retry re-reads.
  loaded.catch(() => snapshots.delete(auth));
  return loaded;
}

// Every branch this login may operate in: the primary branch (if any) plus
// each ACTIVE assignment's branch. Unrestricted (bypass) users are not
// enumerated here — callers treat `primaryScope.kind === "UNRESTRICTED"` first.
export function accessiblePropertyIds(snapshot: AccessSnapshot): string[] {
  const ids: string[] = [];
  if (snapshot.primaryScope.ownPropertyId) ids.push(snapshot.primaryScope.ownPropertyId);
  for (const a of snapshot.assignments) if (!ids.includes(a.propertyId)) ids.push(a.propertyId);
  return ids;
}

// Does the PRIMARY role apply at this branch? `undefined` = the request has no
// branch context at all (a route that never attached one): the primary role's
// legacy, branch-agnostic behaviour is kept, exactly as before WP-8C.
export function primaryCovers(snapshot: AccessSnapshot, propertyId: string | undefined): boolean {
  const scope = snapshot.primaryScope;
  if (scope.kind === "UNRESTRICTED") return true;
  if (propertyId === undefined) return true;
  return scope.kind === "OWN_BRANCH" && scope.ownPropertyId === propertyId;
}
