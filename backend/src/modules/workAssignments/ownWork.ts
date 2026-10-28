import type { WorkAssignmentStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import type { AuthContext } from "../auth/authMiddleware.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

// WP-8C — the reusable "own work" building block.
//
// Three different questions that must never be conflated:
//   - view/manage a department's work   -> an explicit permission key (supervisor);
//   - view MY assigned work             -> /work-assignments/mine (authenticated + linked Staff);
//   - update MY assigned work           -> THIS module: the record's assignee must be the
//                                          Staff row linked to the SIGNED-IN user.
//
// The acting Staff id is ALWAYS resolved here from the session's user id. A
// staff id supplied by the client (body, query, header) is never an input to
// an ownership decision. "Not yours" and "does not exist" are the same
// answer (NotYourWorkError -> 404), so a worker cannot probe other people's
// assignments, and a record at a branch the request is not operating in is
// treated the same way.

export class NotYourWorkError extends Error {
  constructor() {
    super("Not found");
  }
}
export class InvalidOwnTransitionError extends Error {}

export async function resolveActingStaffId(auth: AuthContext): Promise<string> {
  const staffId = await resolveStaffIdForUser(auth.tenantId, auth.userId);
  if (!staffId) throw new NotYourWorkError();
  return staffId;
}

export async function assertMaintenanceTaskAssignedTo(tenantId: string, taskId: string, staffId: string, contextPropertyId: string | undefined): Promise<void> {
  const task = await withTenant(tenantId, (tx) => tx.maintenanceTask.findFirst({ where: { id: taskId }, select: { assignedToStaffId: true, propertyId: true } }));
  if (!task || task.assignedToStaffId !== staffId) throw new NotYourWorkError();
  try {
    assertPropertyContextMatch(task.propertyId, contextPropertyId);
  } catch (error) {
    if (error instanceof PropertyMismatchError) throw new NotYourWorkError();
    throw error;
  }
}

// A worker advances their own task forward only: start it, then finish it.
// Cancelling, reopening or skipping a step is a supervisory action.
const OWN_TRANSITIONS: Partial<Record<WorkAssignmentStatus, WorkAssignmentStatus[]>> = {
  PENDING: ["IN_PROGRESS"],
  IN_PROGRESS: ["COMPLETED"],
};

export async function updateMyWorkAssignmentStatus(
  tenantId: string,
  assignmentId: string,
  staffId: string,
  next: WorkAssignmentStatus,
  contextPropertyId: string | undefined,
) {
  return withTenant(tenantId, async (tx) => {
    const row = await tx.workAssignment.findFirst({ where: { id: assignmentId, staffId } });
    if (!row) throw new NotYourWorkError();
    try {
      assertPropertyContextMatch(row.propertyId, contextPropertyId);
    } catch (error) {
      if (error instanceof PropertyMismatchError) throw new NotYourWorkError();
      throw error;
    }
    if (!(OWN_TRANSITIONS[row.status] ?? []).includes(next)) {
      throw new InvalidOwnTransitionError(`You can't move this task from ${row.status} to ${next}. Ask a supervisor.`);
    }
    return tx.workAssignment.update({
      where: { id: row.id },
      data: { status: next, completedAt: next === "COMPLETED" ? new Date() : null },
    });
  });
}
