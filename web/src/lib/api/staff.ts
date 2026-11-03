import { api } from "./client";
import type { EmploymentStatus, Staff } from "./types";

// Phase D3.1 (Business Unit Operational Completeness Program) — Staff is
// the real workforce entity; a login (User) is optional and granted
// separately via grantStaffSystemAccess. See backend schema.prisma's
// Staff model comment.

// People who were removed (left the business) are not returned unless includeRemoved is true; only the staff
// directories need them, to show their history and offer "Reactivate".
export function listStaff(propertyId?: string, businessUnitId?: string, includeRemoved = false) {
  const params = new URLSearchParams();
  if (propertyId) params.set("propertyId", propertyId);
  if (businessUnitId) params.set("businessUnitId", businessUnitId);
  if (includeRemoved) params.set("includeRemoved", "true");
  const qs = params.toString();
  return api.get<Staff[]>(qs ? `/staff?${qs}` : "/staff");
}

export function createStaff(input: {
  fullName: string;
  employeeNumber?: string;
  jobTitle?: string;
  phone?: string;
  email?: string;
  hireDate?: string;
  managerId?: string;
  primaryPropertyId?: string;
  primaryBusinessUnitId?: string;
  responsibilities?: string[];
}) {
  return api.post<Staff>("/staff", input);
}

export function updateStaff(
  id: string,
  input: Partial<{
    fullName: string;
    employeeNumber: string;
    jobTitle: string;
    phone: string;
    email: string;
    hireDate: string;
    managerId: string | null;
    primaryPropertyId: string | null;
    primaryBusinessUnitId: string | null;
    responsibilities: string[];
  }>,
) {
  return api.patch<Staff>(`/staff/${id}`, input);
}

export function updateStaffStatus(id: string, employmentStatus: EmploymentStatus) {
  return api.patch<Staff>(`/staff/${id}/status`, { employmentStatus });
}

// Grants an existing Staff member a login — the reverse of how staff
// creation used to work. Returns the new User's public shape.
export function grantStaffSystemAccess(id: string, input: { email: string; password: string; role: string }) {
  return api.post<{ id: string; email: string; role: string }>(`/staff/${id}/grant-access`, input);
}

// WP-8C — additional, branch-scoped roles for one login. `User.role` stays
// the primary role; these rows ADD authority at one branch (optionally limited
// to one business unit). Every call is re-checked by the server (grant ceiling,
// no self-grant, branch scope); the UI only presents what the server allows.
export interface StaffRoleAssignment {
  id: string;
  roleKey: string;
  propertyId: string;
  businessUnitId: string | null;
  status: "ACTIVE" | "REVOKED";
  source: string;
  reason: string | null;
  grantedByUserId: string | null;
  grantedAt: string;
  revokedAt: string | null;
  revokedByUserId: string | null;
  revokeReason: string | null;
}

export interface StaffAccess {
  staffId: string;
  hasLogin: boolean;
  primaryRole: { roleKey: string; branch: string | null } | null;
  assignments: StaffRoleAssignment[];
}

export function getStaffAccess(staffId: string) {
  return api.get<StaffAccess>(`/staff/${staffId}/access`);
}

export function assignStaffRole(
  staffId: string,
  input: { roleKey: string; propertyId: string; businessUnitId?: string | null; reason?: string | null },
) {
  return api.post<StaffRoleAssignment>(`/staff/${staffId}/role-assignments`, input);
}

export function revokeStaffRoleAssignment(staffId: string, assignmentId: string, reason?: string | null) {
  return api.post<StaffRoleAssignment>(`/staff/${staffId}/role-assignments/${assignmentId}/revoke`, { reason: reason ?? null });
}

export function changeStaffPrimaryRole(staffId: string, roleKey: string) {
  return api.put<{ userId: string; role: string }>(`/staff/${staffId}/primary-role`, { roleKey });
}
