import { api } from "./client";
import type { EmploymentStatus, Staff } from "./types";

// Phase D3.1 (Business Unit Operational Completeness Program) — Staff is
// the real workforce entity; a login (User) is optional and granted
// separately via grantStaffSystemAccess. See backend schema.prisma's
// Staff model comment.

export function listStaff(propertyId?: string, businessUnitId?: string) {
  const params = new URLSearchParams();
  if (propertyId) params.set("propertyId", propertyId);
  if (businessUnitId) params.set("businessUnitId", businessUnitId);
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
