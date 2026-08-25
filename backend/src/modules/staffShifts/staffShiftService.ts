import { ShiftAttendanceStatus, ShiftPeriod } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export async function listStaffShifts(tenantId: string, filters: { propertyId?: string; date: string }) {
  return withTenant(tenantId, (tx) =>
    tx.staffShift.findMany({
      where: { propertyId: filters.propertyId, date: new Date(filters.date) },
      include: { user: { select: { id: true, email: true, role: true } } },
      orderBy: [{ period: "asc" }, { createdAt: "asc" }],
    }),
  );
}

export async function createStaffShift(
  tenantId: string,
  input: { propertyId: string; userId: string; date: string; period: ShiftPeriod; note?: string },
) {
  return withTenant(tenantId, (tx) =>
    tx.staffShift.create({
      data: { tenantId, propertyId: input.propertyId, userId: input.userId, date: new Date(input.date), period: input.period, note: input.note },
    }),
  );
}

// A plain status field, not a state machine — same reasoning already used
// for GuestServiceRequest: marking someone Present by mistake and
// correcting it to Late a minute later shouldn't be blocked by transition
// rules, there's no real production line here to protect.
export async function markShiftAttendance(tenantId: string, shiftId: string, status: ShiftAttendanceStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.staffShift.findUniqueOrThrow({ where: { id: shiftId }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);

    const shift = await tx.staffShift.update({
      where: { id: shiftId },
      data: { status },
      include: { user: { select: { email: true } } },
    });

    if (status === "ABSENT") {
      await publishEvent(tx, tenantId, "staff.shift_absent", {
        shiftId: shift.id,
        userEmail: shift.user.email,
        date: shift.date.toISOString().slice(0, 10),
        period: shift.period,
        propertyId: shift.propertyId,
      });
    }

    return shift;
  });
}

export async function deleteStaffShift(tenantId: string, shiftId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const shift = await tx.staffShift.findUniqueOrThrow({ where: { id: shiftId }, select: { propertyId: true } });
    assertPropertyContextMatch(shift.propertyId, contextPropertyId);
    return tx.staffShift.delete({ where: { id: shiftId } });
  });
}
