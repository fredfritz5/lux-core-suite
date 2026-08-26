import { api } from "./client";
import type { GymMembershipStatus } from "./gym";

export interface GymMember {
  id: string;
  planId: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: GymMembershipStatus;
  startDate: string;
  endDate: string;
  createdAt: string;
  plan?: { id: string; name: string };
}

export function listMembers() {
  return api.get<GymMember[]>("/gym/members");
}

export function createMember(input: { planId: string; fullName: string; email?: string; phone?: string; startDate: string; endDate: string }) {
  return api.post<GymMember>("/gym/members", input);
}

export function updateMember(
  id: string,
  input: Partial<{ planId: string; fullName: string; email: string; phone: string; startDate: string; endDate: string }>,
) {
  return api.patch<GymMember>(`/gym/members/${id}`, input);
}

export function deleteMember(id: string) {
  return api.delete<void>(`/gym/members/${id}`);
}

export function changeMembershipStatus(id: string, status: GymMembershipStatus) {
  return api.patch<GymMember>(`/gym/members/${id}/status`, { status });
}

export function sellMembership(input: {
  planId: string;
  fullName: string;
  email?: string;
  phone?: string;
  startDate: string;
  endDate: string;
  method: "CASH" | "CARD";
}) {
  return api.post<GymMember>("/gym/members/sell", input);
}
