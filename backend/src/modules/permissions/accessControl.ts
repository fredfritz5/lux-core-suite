import type { AuthContext } from "../auth/authMiddleware.js";
import { getRole } from "../roles/roleService.js";
import { RESOURCES, type Resource } from "./permissionCatalog.js";
import { getGrantedResources, resourceFitsAssignmentUnit, resourceFitsRoleScope } from "./permissionService.js";
import { accessiblePropertyIds, loadAccessSnapshot, primaryCovers, type AssignmentRecord } from "./accessSnapshot.js";

// WP-8C — scope-aware authorization. This is the backend's single answer to
// "may this login do X at branch P?". The web app and the future Flutter app
// consume its results (via /my-access); neither re-derives them.
//
// THE rule that prevents the confused-deputy case: each assignment is judged
// as an indivisible (role grants this key) AND (assignment covers this
// branch) AND (assignment's unit covers this key) triple. Keys are never
// pooled across assignments first and then checked against a pooled scope —
// a cashier grant held at branch A cannot be spent at branch B just because
// the same person is a receptionist at B.

type RoleRow = Awaited<ReturnType<typeof getRole>>;

async function roleGrants(tenantId: string, roleKey: string, roleRow: RoleRow, resource: string): Promise<boolean> {
  if (!resourceFitsRoleScope(roleRow, resource)) return false;
  return (await getGrantedResources(tenantId, roleKey)).has(resource);
}

// WP-8C (integration) — when the operation acts on a record that belongs to ONE
// business unit (a payment, an import into a unit), a role or assignment that is
// limited to a unit may only act on records of THAT unit, even through a shared
// key such as payments.refund. Unlimited roles/assignments are unaffected.
export interface RecordUnitScope {
  businessUnitId: string | null | undefined;
}

function unitAllows(limit: string | null | undefined, recordUnit: string | null | undefined): boolean {
  return !limit || !recordUnit || limit === recordUnit;
}

async function assignmentGrants(tenantId: string, a: AssignmentRecord, resource: string, record?: RecordUnitScope): Promise<boolean> {
  const roleRow = await getRole(tenantId, a.roleKey);
  // A revoked/deleted role, or a bypass role (never assignable) grants nothing here.
  if (!roleRow || roleRow.bypassesPermissionChecks) return false;
  if (!resourceFitsAssignmentUnit(a.businessUnitId, resource)) return false;
  if (!unitAllows(a.businessUnitId, record?.businessUnitId)) return false;
  if (roleRow.scope === "BUSINESS_UNIT" && !unitAllows(roleRow.businessUnitId, record?.businessUnitId)) return false;
  return roleGrants(tenantId, a.roleKey, roleRow, resource);
}

// `propertyId` is the request's validated branch (req.propertyContext.propertyId),
// or undefined for a route that carries no branch context. With no branch
// context only the primary role (legacy behaviour) can answer yes: an
// assignment is a branch-scoped grant and has no meaning without a branch.
export async function hasPermissionInContext(
  auth: AuthContext,
  propertyId: string | undefined,
  resource: Resource,
  record?: RecordUnitScope,
): Promise<boolean> {
  const primaryRole = await getRole(auth.tenantId, auth.role);
  if (primaryRole?.bypassesPermissionChecks) return true;

  const snapshot = await loadAccessSnapshot(auth);
  const primaryUnitOk = primaryRole?.scope !== "BUSINESS_UNIT" || unitAllows(primaryRole.businessUnitId, record?.businessUnitId);
  if (primaryUnitOk && primaryCovers(snapshot, propertyId) && (await roleGrants(auth.tenantId, auth.role, primaryRole, resource))) return true;

  if (propertyId === undefined) return false;
  for (const a of snapshot.assignments) {
    if (a.propertyId !== propertyId) continue;
    if (await assignmentGrants(auth.tenantId, a, resource, record)) return true;
  }
  return false;
}

// The effective key set at one branch — what navigation, landing and the
// mobile app should render for that branch.
export async function resourcesInContext(auth: AuthContext, propertyId: string | undefined): Promise<Resource[]> {
  const primaryRole = await getRole(auth.tenantId, auth.role);
  if (primaryRole?.bypassesPermissionChecks) return [...RESOURCES];

  const snapshot = await loadAccessSnapshot(auth);
  const out = new Set<string>();
  if (primaryCovers(snapshot, propertyId)) {
    for (const r of await getGrantedResources(auth.tenantId, auth.role)) if (resourceFitsRoleScope(primaryRole, r)) out.add(r);
  }
  if (propertyId !== undefined) {
    for (const a of snapshot.assignments) {
      if (a.propertyId !== propertyId) continue;
      const roleRow = await getRole(auth.tenantId, a.roleKey);
      if (!roleRow || roleRow.bypassesPermissionChecks) continue;
      for (const r of await getGrantedResources(auth.tenantId, a.roleKey)) {
        if (resourceFitsRoleScope(roleRow, r) && resourceFitsAssignmentUnit(a.businessUnitId, r)) out.add(r);
      }
    }
  }
  return [...out].filter((r): r is Resource => (RESOURCES as readonly string[]).includes(r));
}

export interface AccessibleBranch {
  propertyId: string;
  // The role keys in force at this branch, primary first.
  roles: { roleKey: string; roleName: string; source: "PRIMARY" | "ASSIGNMENT"; assignmentId: string | null; businessUnitId: string | null }[];
  resources: Resource[];
}

// One call, every branch: the complete effective-access picture for the
// signed-in login. Property switching in the UI is navigation only; the
// server still re-checks (role + branch + unit) on every request.
export async function describeMyAccess(auth: AuthContext) {
  const primaryRole = await getRole(auth.tenantId, auth.role);
  const snapshot = await loadAccessSnapshot(auth);
  const bypass = primaryRole?.bypassesPermissionChecks === true;

  const branches = new Map<string, AccessibleBranch>();
  const ensure = (propertyId: string): AccessibleBranch => {
    let b = branches.get(propertyId);
    if (!b) {
      b = { propertyId, roles: [], resources: [] };
      branches.set(propertyId, b);
    }
    return b;
  };

  if (!bypass && snapshot.primaryScope.ownPropertyId) {
    ensure(snapshot.primaryScope.ownPropertyId).roles.push({
      roleKey: auth.role,
      roleName: primaryRole?.name ?? auth.role,
      source: "PRIMARY",
      assignmentId: null,
      businessUnitId: primaryRole?.scope === "BUSINESS_UNIT" ? primaryRole.businessUnitId : null,
    });
  }
  for (const a of snapshot.assignments) {
    const roleRow = await getRole(auth.tenantId, a.roleKey);
    if (!roleRow || roleRow.bypassesPermissionChecks) continue;
    ensure(a.propertyId).roles.push({
      roleKey: a.roleKey,
      roleName: roleRow.name,
      source: "ASSIGNMENT",
      assignmentId: a.id,
      businessUnitId: a.businessUnitId ?? (roleRow.scope === "BUSINESS_UNIT" ? roleRow.businessUnitId : null),
    });
  }
  for (const b of branches.values()) b.resources = await resourcesInContext(auth, b.propertyId);

  return {
    primaryRole: { roleKey: auth.role, roleName: primaryRole?.name ?? auth.role, bypassesPermissionChecks: bypass },
    branchScope: snapshot.primaryScope.kind,
    // Bypass (Owner) logins are not enumerated per branch: they may enter any branch.
    unrestricted: bypass,
    accessiblePropertyIds: bypass ? [] : accessiblePropertyIds(snapshot),
    branches: [...branches.values()],
  };
}

// A tolerant branch pick for read-only "what can I see" endpoints that must
// keep working for a login with no usable branch (they are never a gate):
// the client's choice if this login may operate there, else its default
// branch, else none. This NEVER authorizes anything — gated routes use
// attachPropertyContext, which refuses instead of falling back.
export async function pickBranchForDisplay(auth: AuthContext, requested: string | undefined): Promise<string | undefined> {
  const snapshot = await loadAccessSnapshot(auth);
  if (snapshot.primaryScope.kind === "UNRESTRICTED") return requested;
  const allowed = accessiblePropertyIds(snapshot);
  if (requested && allowed.includes(requested)) return requested;
  return allowed[0];
}
