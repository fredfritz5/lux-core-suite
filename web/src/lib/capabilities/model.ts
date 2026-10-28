// WP-8A2 — capability-based frontend authorization: the pure core.
//
// Primary rule: PERMISSIONS DETERMINE AUTHORITY. Role names are labels and
// default bundles, never frontend authorization rules. Everything here is
// derived from what the backend says the signed-in user can do
// (GET /permissions/catalog -> `me`), never from localStorage, a role
// label, or any client-side choice.
//
// This layer is UX only. Hiding a link or rendering an access-denied
// state is never the security boundary: every API route still enforces
// requireAuth -> attachPropertyContext -> requireBusinessUnit ->
// requirePermission server-side, and every backend error is still shown
// to the user even when the frontend expected the action to be allowed.
//
// Deliberately free of React, routing and fetch so it can be unit-tested
// directly (web/tests/capabilities/*.test.ts) and reused by the landing
// resolver, the route registry, the nav builder and every page.

// What the backend returns for the signed-in user (GET /permissions/catalog).
export interface PermissionCatalogResponse {
  resources: string[];
  legacyImplications: Record<string, string[][]>;
  me: {
    role: string;
    roleName: string;
    bypassesPermissionChecks: boolean;
    branchScope: "UNRESTRICTED" | "OWN_BRANCH" | "NO_ACCESS";
    explicit: string[];
    effective: string[];
    impliedBy: Record<string, string[][]>;
    // WP-8C — the branch these capabilities were computed for and the role
    // assignments in force there (primary first). Optional: older servers
    // omit them and the snapshot then describes the primary role only.
    branchId?: string | null;
    roles?: ActiveRole[];
  };
}

export interface ActiveRole {
  roleKey: string;
  roleName: string;
  source: "PRIMARY" | "ASSIGNMENT";
  assignmentId: string | null;
  businessUnitId: string | null;
}

// Platform rules the backend enforces by something other than a resource
// key. They are mirrored here — in ONE place — rather than re-implemented
// per page, so a future backend change (WP-8C) has exactly one frontend
// counterpart to update:
//   - "platform.portfolio": cross-property ("All properties") scope. The
//     backend's getUserBranchScope grants UNRESTRICTED only to roles with
//     bypassesPermissionChecks; every Owner portfolio page depends on it.
//   - "platform.ownerAdministration": the backend gates the permission grid
//     (GET/PUT /role-permissions), custom role creation (POST /roles) and
//     branch creation/deletion (POST/DELETE /properties) with
//     requireRole("OWNER") — a role-name rule on the SERVER. The frontend
//     must mirror the server's actual rule or it would offer controls the
//     server refuses. It is the only role-name comparison in the frontend's
//     authorization path, and it compares against the server-reported role
//     of the current session, never a client-chosen value.
export type DerivedCapability = "platform.portfolio" | "platform.ownerAdministration";

export type CapabilityStatus = "loading" | "ready" | "error" | "unauthenticated";

export interface CapabilitySnapshot {
  status: CapabilityStatus;
  role: string | null;
  roleName: string | null;
  bypass: boolean;
  branchScope: "UNRESTRICTED" | "OWN_BRANCH" | "NO_ACCESS" | null;
  effective: ReadonlySet<string>;
  branchId: string | null;
  activeRoles: readonly ActiveRole[];
  explicit: ReadonlySet<string>;
  impliedBy: Readonly<Record<string, string[][]>>;
  derived: ReadonlySet<DerivedCapability>;
  catalog: readonly string[];
  legacyImplications: Readonly<Record<string, string[][]>>;
}

const EMPTY: ReadonlySet<string> = new Set();

export function emptySnapshot(status: CapabilityStatus): CapabilitySnapshot {
  return {
    status,
    role: null,
    roleName: null,
    bypass: false,
    branchScope: null,
    effective: EMPTY,
    branchId: null,
    activeRoles: [],
    explicit: EMPTY,
    impliedBy: {},
    derived: new Set(),
    catalog: [],
    legacyImplications: {},
  };
}

export function snapshotFromCatalog(response: PermissionCatalogResponse): CapabilitySnapshot {
  const me = response.me;
  const derived = new Set<DerivedCapability>();
  if (me.bypassesPermissionChecks) derived.add("platform.portfolio");
  // Mirrors requireRole("OWNER") on the server (see DerivedCapability).
  if (me.role === "OWNER") derived.add("platform.ownerAdministration");
  return {
    status: "ready",
    role: me.role,
    roleName: me.roleName,
    bypass: me.bypassesPermissionChecks,
    branchScope: me.branchScope,
    effective: new Set(me.effective),
    branchId: me.branchId ?? null,
    activeRoles: me.roles ?? [],
    explicit: new Set(me.explicit),
    impliedBy: me.impliedBy ?? {},
    derived,
    catalog: response.resources,
    legacyImplications: response.legacyImplications ?? {},
  };
}

// A requirement is satisfied when EVERY clause present is satisfied:
//   anyOf   — at least one of these effective keys;
//   allOf   — every one of these effective keys;
//   derived — the platform rule (see DerivedCapability).
// An empty requirement means "any authenticated staff member".
export interface Requirement {
  anyOf?: readonly string[];
  allOf?: readonly string[];
  derived?: DerivedCapability;
}

export interface RequirementResult {
  allowed: boolean;
  // Keys the user would need (for the access-denied explanation).
  missing: string[];
  missingDerived?: DerivedCapability;
}

// Fails closed: anything other than a fully loaded snapshot is "not allowed".
export function evaluateRequirement(snapshot: CapabilitySnapshot, requirement: Requirement): RequirementResult {
  if (snapshot.status !== "ready") return { allowed: false, missing: [] };
  const missing: string[] = [];
  if (requirement.anyOf && requirement.anyOf.length > 0 && !requirement.anyOf.some((k) => snapshot.effective.has(k))) {
    missing.push(...requirement.anyOf);
  }
  for (const key of requirement.allOf ?? []) {
    if (!snapshot.effective.has(key)) missing.push(key);
  }
  if (requirement.derived && !snapshot.derived.has(requirement.derived)) {
    return { allowed: false, missing, missingDerived: requirement.derived };
  }
  return { allowed: missing.length === 0, missing };
}

export function can(snapshot: CapabilitySnapshot, key: string): boolean {
  return snapshot.status === "ready" && snapshot.effective.has(key);
}

export function canAny(snapshot: CapabilitySnapshot, keys: readonly string[]): boolean {
  return snapshot.status === "ready" && keys.some((k) => snapshot.effective.has(k));
}

export function hasDerived(snapshot: CapabilitySnapshot, capability: DerivedCapability): boolean {
  return snapshot.status === "ready" && snapshot.derived.has(capability);
}

// ---------------------------------------------------------------------
// Legacy implication helpers — the frontend mirror of the backend's
// expandEffectiveResources (permissionCatalog.ts). Used ONLY to predict
// what a grid edit will do before it is sent, so the Owner can be warned
// that an unticked key will stay effective. The rules themselves always
// come from the backend catalog response, never a frontend copy, and the
// server's answer after saving is what the grid finally displays.
// ---------------------------------------------------------------------
export function expandEffective(explicit: Iterable<string>, implications: Readonly<Record<string, string[][]>>): Set<string> {
  const effective = new Set(explicit);
  for (const [implied, sets] of Object.entries(implications)) {
    if (effective.has(implied)) continue;
    if (sets.some((set) => set.every((key) => effective.has(key)))) effective.add(implied);
  }
  return effective;
}

// Which currently-held keys keep `key` effective even when it is not
// explicitly granted. Empty when it would genuinely be revoked.
export function implicationSources(
  key: string,
  explicit: Iterable<string>,
  implications: Readonly<Record<string, string[][]>>,
): string[][] {
  const held = new Set(explicit);
  held.delete(key);
  return (implications[key] ?? []).filter((set) => set.every((k) => held.has(k)));
}

// The keys whose removal would actually revoke `key` — i.e. for every
// satisfied requirement set, at least one member must go.
export function keysThatImply(key: string, implications: Readonly<Record<string, string[][]>>): string[] {
  return [...new Set((implications[key] ?? []).flat())];
}
