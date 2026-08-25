import type { GymMembershipStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

export function listMembers(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.gymMember.findMany({
      where: { tenantId, propertyId },
      orderBy: { createdAt: "desc" },
      include: { plan: { select: { id: true, name: true } } },
    }),
  );
}

export function createMember(
  tenantId: string,
  propertyId: string,
  input: { planId: string; fullName: string; email?: string; phone?: string; startDate: string; endDate: string },
) {
  return withTenant(tenantId, async (tx) => {
    const plan = await tx.gymMembershipPlan.findUniqueOrThrow({ where: { id: input.planId }, select: { propertyId: true } });
    if (plan.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.gymMember.create({
      data: {
        tenantId,
        propertyId,
        planId: input.planId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
      },
    });
  });
}

// General details only — status is never part of this input. A member's
// status is a state-machine transition (see changeMembershipStatus below),
// not a field an edit form can set directly.
export async function updateMember(
  tenantId: string,
  id: string,
  input: { planId?: string; fullName?: string; email?: string; phone?: string; startDate?: string; endDate?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymMember.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymMember.update({
      where: { id },
      data: {
        planId: input.planId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        startDate: input.startDate ? new Date(input.startDate) : undefined,
        endDate: input.endDate ? new Date(input.endDate) : undefined,
      },
    });
  });
}

export async function deleteMember(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymMember.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymMember.delete({ where: { id } });
  });
}

// The explicit state machine the spec calls for — unlike Restaurant's
// table status or Spa's therapist availability, an invalid transition
// (e.g. CANCELLED -> ACTIVE) is rejected here, not just any authorized
// change allowed directly. No automatic date-based expiry this phase (that
// needs a scheduler, out of scope) — every transition is an explicit admin
// action validated against this table.
const ALLOWED_TRANSITIONS: Record<GymMembershipStatus, GymMembershipStatus[]> = {
  ACTIVE: ["SUSPENDED", "CANCELLED", "EXPIRED"],
  SUSPENDED: ["ACTIVE", "CANCELLED"],
  EXPIRED: ["ACTIVE", "CANCELLED"],
  CANCELLED: [],
};

export class InvalidMembershipTransitionError extends Error {
  constructor(
    public readonly from: GymMembershipStatus,
    public readonly to: GymMembershipStatus,
  ) {
    super(`Cannot change membership status from ${from} to ${to}`);
  }
}

export async function changeMembershipStatus(tenantId: string, id: string, status: GymMembershipStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const member = await tx.gymMember.findUniqueOrThrow({ where: { id }, select: { status: true, propertyId: true } });
    assertPropertyContextMatch(member.propertyId, contextPropertyId);
    if (member.status !== status && !ALLOWED_TRANSITIONS[member.status].includes(status)) {
      throw new InvalidMembershipTransitionError(member.status, status);
    }
    return tx.gymMember.update({ where: { id }, data: { status } });
  });
}
