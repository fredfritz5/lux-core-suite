import type { StaffRoleAssignment } from "@/lib/api/staff";

// WP-8C — pure helpers behind the staff "Roles and access" section, kept
// separate from React so the rules are unit-testable.

export function splitAssignments(assignments: readonly StaffRoleAssignment[]) {
  const active = assignments.filter((a) => a.status === "ACTIVE");
  const history = assignments
    .filter((a) => a.status === "REVOKED")
    .slice()
    .sort((a, b) => (b.revokedAt ?? "").localeCompare(a.revokedAt ?? ""));
  return { active, history };
}

// Business units that can be chosen for an assignment at a branch: only
// units active there. Choosing none means "every unit the role itself allows"
// (a unit-limited role carries its own unit).
export function unitChoicesForBranch(
  activeUnitsByProperty: Readonly<Record<string, readonly string[]>>,
  propertyId: string | undefined,
): string[] {
  if (!propertyId) return [];
  return [...(activeUnitsByProperty[propertyId] ?? [])].sort();
}

export interface AssignableRole {
  key: string;
  name: string;
  isSystem: boolean;
  bypasses: boolean;
}

// Roles offered in the "add a role" form: never a bypass (Owner/AI) role, and
// never a role the person already holds as an active assignment at the SAME
// branch (the server refuses a duplicate).
export function assignableRoles(
  roles: readonly AssignableRole[],
  opts: { active: readonly StaffRoleAssignment[]; propertyId?: string },
): AssignableRole[] {
  return roles
    .filter((r) => !r.bypasses)
    .filter((r) => !(opts.propertyId && opts.active.some((a) => a.roleKey === r.key && a.propertyId === opts.propertyId)))
    .slice()
    .sort((a, b) => Number(b.isSystem) - Number(a.isSystem) || a.name.localeCompare(b.name));
}

export function assignmentScopeLabel(a: Pick<StaffRoleAssignment, "businessUnitId">, unitName: (id: string) => string): string {
  return a.businessUnitId ? `${unitName(a.businessUnitId)} only` : "Every unit this role allows";
}

// The form is not offered for yourself, a person without a login or a
// terminated person: the server refuses all three; hiding it avoids a dead end.
export function assignmentFormBlockedReason(input: { hasLogin: boolean; terminated: boolean; isSelf: boolean }): string | null {
  if (input.isSelf) return "You can't change your own access. Ask another manager.";
  if (!input.hasLogin) return "This person has no login yet. Give them a login first.";
  if (input.terminated) return "A terminated staff member can't be given more access.";
  return null;
}
