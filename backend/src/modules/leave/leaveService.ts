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

export function listLeaveRequests(
  tenantId: string,
  filters: { propertyId?: string; staffId?: string; status?: LeaveStatus },
) {
  return withTenant(tenantId, (tx) =>
    tx.leaveRequest.findMany({
      where: { propertyId: filters.propertyId, staffId: filters.staffId, status: filters.status },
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

    return tx.leaveRequest.update({
      where: { id: leaveRequestId },
      data: { status: input.status, approvedByStaffId: input.approvedByStaffId, decidedAt: new Date() },
    });
  });
}
