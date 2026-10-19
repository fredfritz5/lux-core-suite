import type { Staff } from "@/lib/api/types";
import { businessUnitForResource } from "@/lib/capabilities/grid";
import { businessUnitName } from "@/lib/business-unit-names";

// Staff & Permissions workspace (Owner) — the pure logic behind the unified
// staff directory: its filters and the "what can this person's role do at
// their branch" summary. Display only: every action on the page is still
// authorized by the server (requirePermission("staff"), the WP-8A1 grant
// ceiling, requireRole("OWNER") on the permission grid). Effective keys come
// from the server's own answer (GET /permissions/catalog/roles); nothing
// here re-derives authority.

export const FILTER_ALL = "__all__";
export const FILTER_NONE = "__none__";

export interface StaffDirectoryFilter {
  search: string;
  // FILTER_ALL, FILTER_NONE ("No branch assigned") or a property id.
  branch: string;
  // FILTER_ALL, FILTER_NONE ("Not tied to a unit") or a Business Unit id.
  unit: string;
  // FILTER_ALL, FILTER_NONE ("No login") or a role key.
  role: string;
  // FILTER_ALL or an EmploymentStatus.
  status: string;
}

export const EMPTY_FILTER: StaffDirectoryFilter = { search: "", branch: FILTER_ALL, unit: FILTER_ALL, role: FILTER_ALL, status: FILTER_ALL };

export function filterStaff(staff: readonly Staff[], f: StaffDirectoryFilter): Staff[] {
  const q = f.search.trim().toLowerCase();
  return staff.filter((s) => {
    if (f.branch === FILTER_NONE && s.primaryPropertyId) return false;
    if (f.branch !== FILTER_ALL && f.branch !== FILTER_NONE && s.primaryPropertyId !== f.branch) return false;
    if (f.unit === FILTER_NONE && s.primaryBusinessUnitId) return false;
    if (f.unit !== FILTER_ALL && f.unit !== FILTER_NONE && s.primaryBusinessUnitId !== f.unit) return false;
    if (f.role === FILTER_NONE && s.user) return false;
    if (f.role !== FILTER_ALL && f.role !== FILTER_NONE && s.user?.role !== f.role) return false;
    if (f.status !== FILTER_ALL && s.employmentStatus !== f.status) return false;
    if (q && !`${s.fullName} ${s.jobTitle ?? ""} ${s.employeeNumber ?? ""} ${s.user?.email ?? ""} ${s.email ?? ""}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

// The Business Unit filter offers only units that really exist for this
// organization: those ACTIVE at the chosen branch (or at any branch when
// "All branches" is chosen), plus any unit a staff record is still assigned
// to (so nobody becomes unfindable after a unit is suspended). A
// Restaurant-only organization therefore never sees "Accommodation".
export function unitFilterOptions(
  staff: readonly Staff[],
  activeUnitsByProperty: Readonly<Record<string, readonly string[]>>,
  branch: string,
): string[] {
  const ids = new Set<string>();
  const branchIds = branch === FILTER_ALL ? Object.keys(activeUnitsByProperty) : branch === FILTER_NONE ? [] : [branch];
  for (const id of branchIds) for (const unit of activeUnitsByProperty[id] ?? []) ids.add(unit);
  for (const s of staff) {
    if (!s.primaryBusinessUnitId) continue;
    if (branch === FILTER_ALL || (branch === FILTER_NONE ? !s.primaryPropertyId : s.primaryPropertyId === branch)) ids.add(s.primaryBusinessUnitId);
  }
  return [...ids].sort((a, b) => businessUnitName(a).localeCompare(businessUnitName(b)));
}

export interface PermissionGroup {
  // null = platform / shared keys (work regardless of installed units).
  unitId: string | null;
  label: string;
  keys: string[];
}

export interface RoleAccessSummary {
  // Keys that take effect for this person (platform keys + keys of units
  // active at their branch).
  applies: PermissionGroup[];
  // Keys the role holds that do nothing at this branch because their unit
  // isn't active there.
  inactive: PermissionGroup[];
  appliesCount: number;
  inactiveCount: number;
}

function groupKeys(keys: readonly string[]): PermissionGroup[] {
  const map = new Map<string | null, string[]>();
  for (const key of keys) {
    const unit = businessUnitForResource(key) ?? null;
    map.set(unit, [...(map.get(unit) ?? []), key]);
  }
  return [...map.entries()]
    .map(([unitId, groupKeys]) => ({ unitId, label: unitId ? businessUnitName(unitId) : "Platform & shared", keys: [...groupKeys].sort() }))
    .sort((a, b) => (a.unitId === null ? -1 : b.unitId === null ? 1 : a.label.localeCompare(b.label)));
}

// `activeUnits` = units active at the person's branch; null when unknown
// (no branch, or still loading) — then nothing is classified as inactive.
export function summarizeRoleAccess(effective: readonly string[], activeUnits: ReadonlySet<string> | null): RoleAccessSummary {
  const applies: string[] = [];
  const inactive: string[] = [];
  for (const key of effective) {
    const unit = businessUnitForResource(key);
    if (unit && activeUnits && !activeUnits.has(unit)) inactive.push(key);
    else applies.push(key);
  }
  return { applies: groupKeys(applies), inactive: groupKeys(inactive), appliesCount: applies.length, inactiveCount: inactive.length };
}

// Why a login granted to this staff member would not work, if it would
// not. Mirrors the server's getUserBranchScope: in an organization with
// two or more branches a login whose Staff record has no branch is
// NO_ACCESS (every request refused). UX only — the server decides.
export function grantBlockedReason(staff: Pick<Staff, "primaryPropertyId" | "employmentStatus" | "user">, branchCount: number): string | undefined {
  if (staff.user) return "This person already has a login.";
  if (staff.employmentStatus === "TERMINATED") return "Terminated staff can't be given a login. Reactivate them first.";
  if (!staff.primaryPropertyId && branchCount > 1) {
    return "Assign this person to a branch first. In an organization with more than one branch, a login without a branch is refused everywhere.";
  }
  return undefined;
}

export interface GrantFormErrors {
  email?: string;
  password?: string;
  role?: string;
}

export function validateGrantForm(input: { email: string; password: string; role: string }): GrantFormErrors {
  const errors: GrantFormErrors = {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) errors.email = "Enter the email this person will sign in with.";
  if (input.password.length < 8) errors.password = "Use at least 8 characters.";
  if (!input.role) errors.role = "Choose the role this login will have.";
  return errors;
}
