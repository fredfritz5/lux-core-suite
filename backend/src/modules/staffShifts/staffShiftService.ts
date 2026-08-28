import { ShiftAttendanceStatus, ShiftPeriod } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

const staffSelect = { id: true, fullName: true, jobTitle: true, user: { select: { id: true, email: true, role: true } } } as const;

export async function listStaffShifts(tenantId: string, filters: { propertyId?: string; date: string }) {
  return withTenant(tenantId, (tx) =>
    tx.staffShift.findMany({
      where: { propertyId: filters.propertyId, date: new Date(filters.date) },
      include: { staff: { select: staffSelect } },
      orderBy: [{ period: "asc" }, { createdAt: "asc" }],
    }),
  );
}

export async function createStaffShift(
  tenantId: string,
  input: {
    propertyId: string;
    staffId: string;
    date: string;
    period: ShiftPeriod;
    note?: string;
    // Phase D3 — both optional. A manager who only needs a period-based
    // schedule (the original behavior) can leave these unset entirely;
    // setting them is what unlocks real clock-in/out timekeeping below.
    scheduledStart?: string;
    scheduledEnd?: string;
  },
) {
  return withTenant(tenantId, (tx) =>
    tx.staffShift.create({
      data: {
        tenantId,
        propertyId: input.propertyId,
        staffId: input.staffId,
        date: new Date(input.date),
        period: input.period,
        note: input.note,
        scheduledStart: input.scheduledStart ? new Date(input.scheduledStart) : undefined,
        scheduledEnd: input.scheduledEnd ? new Date(input.scheduledEnd) : undefined,
      },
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
      include: { staff: { select: { fullName: true } } },
    });

    if (status === "ABSENT") {
      await publishEvent(tx, tenantId, "staff.shift_absent", {
        shiftId: shift.id,
        staffName: shift.staff.fullName,
        date: shift.date.toISOString().slice(0, 10),
        period: shift.period,
        propertyId: shift.propertyId,
      });
    }

    return shift;
  });
}

// Phase D3 — real attendance, layered onto the existing shift record
// rather than a disconnected parallel table (see StaffShift's schema
// comment). Both functions are idempotent-ish in intent but not
// idempotent in fact — clocking in twice overwrites the first
// actualClockIn, matching how a manager correcting a mistaken punch
// should work (no separate "undo" concept needed, same philosophy as
// markShiftAttendance above).
export async function clockIn(tenantId: string, shiftId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const shift = await tx.staffShift.findUniqueOrThrow({ where: { id: shiftId } });
    assertPropertyContextMatch(shift.propertyId, contextPropertyId);

    const now = new Date();
    let lateMinutes: number | null = null;
    let status: ShiftAttendanceStatus = "PRESENT";
    if (shift.scheduledStart && now > shift.scheduledStart) {
      lateMinutes = Math.round((now.getTime() - shift.scheduledStart.getTime()) / 60000);
      status = "LATE";
    }

    return tx.staffShift.update({
      where: { id: shiftId },
      data: { actualClockIn: now, lateMinutes, status },
    });
  });
}

export async function clockOut(tenantId: string, shiftId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const shift = await tx.staffShift.findUniqueOrThrow({ where: { id: shiftId } });
    assertPropertyContextMatch(shift.propertyId, contextPropertyId);

    const now = new Date();
    let overtimeMinutes: number | null = null;
    // Only overrides status for an early departure or genuine overtime —
    // otherwise leaves whatever clockIn already set (PRESENT/LATE) alone,
    // since clocking out on time isn't itself a status-worthy event.
    let status: ShiftAttendanceStatus = shift.status;
    if (shift.scheduledEnd) {
      if (now < shift.scheduledEnd) {
        status = "EARLY_DEPARTURE";
      } else {
        overtimeMinutes = Math.round((now.getTime() - shift.scheduledEnd.getTime()) / 60000);
        if (overtimeMinutes > 0) status = "OVERTIME";
      }
    }

    return tx.staffShift.update({
      where: { id: shiftId },
      data: { actualClockOut: now, overtimeMinutes, status },
    });
  });
}

export async function deleteStaffShift(tenantId: string, shiftId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const shift = await tx.staffShift.findUniqueOrThrow({ where: { id: shiftId }, select: { propertyId: true } });
    assertPropertyContextMatch(shift.propertyId, contextPropertyId);
    return tx.staffShift.delete({ where: { id: shiftId } });
  });
}
