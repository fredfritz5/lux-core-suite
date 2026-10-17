import { LeaveStatus, LeaveType } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// Phase D3 — the request/approval foundation only, deliberately: no
// accrual balances, no statutory leave-type rules, no payroll
// integration. Approving a request here does not itself touch any
// StaffShift row — that stays a manager's own, explicit scheduling
// decision, matching the rest of this codebase's preference for
// explicit staff action over implicit cascading state (see
// staffShiftService.ts's markShiftAttendance comment for the same
// philosophy).

export class LeaveRequestAlreadyDecidedError extends Error {
  constructor() {
    super("This leave request has already been decided.");
  }
}

// EPIC1 gap-closure (user feedback, 2026-08-30) — "leave needs to be
// under staff management," i.e. each Business Unit's own staff page
// shows leave for just its own people. businessUnitId filters through
// the staff relation (LeaveRequest has no businessUnitId of its own —
// it belongs to whichever Business Unit the requesting Staff row is
// assigned to via Staff.primaryBusinessUnitId).
export class LeaveSelfDecisionError extends Error {
  constructor() {
    super("You can't approve or reject your own leave request. Another manager must decide it.");
  }
}

export function listLeaveRequests(
  tenantId: string,
  filters: { propertyId?: string; staffId?: string; status?: LeaveStatus; businessUnitId?: string },
) {
  return withTenant(tenantId, (tx) =>
    tx.leaveRequest.findMany({
      where: {
        propertyId: filters.propertyId,
        staffId: filters.staffId,
        status: filters.status,
        ...(filters.businessUnitId ? { staff: { primaryBusinessUnitId: filters.businessUnitId } } : {}),
      },
      include: {
        staff: { select: { id: true, fullName: true, jobTitle: true } },
        approvedByStaff: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface CreateLeaveRequestInput {
  propertyId: string;
  staffId: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  reason?: string;
}

export function createLeaveRequest(tenantId: string, input: CreateLeaveRequestInput) {
  return withTenant(tenantId, (tx) =>
    tx.leaveRequest.create({
      data: {
        tenantId,
        propertyId: input.propertyId,
        staffId: input.staffId,
        type: input.type,
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
        reason: input.reason,
      },
    }),
  );
}

export async function decideLeaveRequest(
  tenantId: string,
  leaveRequestId: string,
  input: { status: "APPROVED" | "REJECTED"; approvedByStaffId: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.leaveRequest.findUniqueOrThrow({ where: { id: leaveRequestId } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    if (existing.status !== "PENDING") throw new LeaveRequestAlreadyDecidedError();
    // P1 (DEF-13 / PF-20) — maker is not checker: nobody decides their own
    // leave request, whatever their role (Owner included). Enforced here,
    // server-side, because the management workspaces now surface leave
    // approvals directly; a hidden button would not be a control.
    if (existing.staffId === input.approvedByStaffId) throw new LeaveSelfDecisionError();

    return tx.leaveRequest.update({
      where: { id: leaveRequestId },
      data: { status: input.status, approvedByStaffId: input.approvedByStaffId, decidedAt: new Date() },
    });
  });
}
