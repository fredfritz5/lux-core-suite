import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// EPIC 1 gap-closure — a plain gym-floor check-in, independent of any
// class or PT session (the most common daily activity at a gym).
// Deliberately its own model, not folded into GymClassBooking or
// GymPersonalTrainingAppointment, per the brief's "distinguish
// membership-sale from attendance from PT-appointment... as separate
// concepts."

export function listAttendance(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.gymAttendance.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { member: { select: { id: true, fullName: true, status: true } } },
      orderBy: { checkedInAt: "desc" },
    }),
  );
}

export class MemberPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`That member does not belong to property ${propertyId}`);
  }
}

export class MemberNotActiveError extends Error {
  constructor() {
    super("Only an ACTIVE member can check in.");
  }
}

export async function checkIn(tenantId: string, propertyId: string, memberId: string) {
  return withTenant(tenantId, async (tx) => {
    const member = await tx.gymMember.findUniqueOrThrow({ where: { id: memberId }, select: { propertyId: true, status: true } });
    if (member.propertyId !== propertyId) throw new MemberPropertyMismatchError(propertyId);
    if (member.status !== "ACTIVE") throw new MemberNotActiveError();
    return tx.gymAttendance.create({
      data: { tenantId, propertyId, memberId },
      include: { member: true },
    });
  });
}

export async function checkOut(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymAttendance.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymAttendance.update({ where: { id }, data: { checkedOutAt: new Date() } });
  });
}
