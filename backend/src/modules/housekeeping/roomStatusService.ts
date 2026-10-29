import { Prisma, RoomStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidRoomStatusTransition } from "./roomStatusStateMachine.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { logStaffActivity } from "../../shared/staffActivity/staffActivityLog.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { syncWorkAssignmentForEntity, closeWorkAssignmentsForEntity } from "../workAssignments/workAssignmentService.js";
import { createMaintenanceTask } from "../maintenance/maintenanceService.js";

async function runTransition(
  tx: Prisma.TransactionClient,
  tenantId: string,
  roomId: string,
  to: RoomStatus,
  contextPropertyId?: string,
) {
  const room = await tx.room.findUniqueOrThrow({ where: { id: roomId } });
  assertPropertyContextMatch(room.propertyId, contextPropertyId);
  assertValidRoomStatusTransition(room.status, to);

  // A room passing inspection means its current cleaning task is done —
  // clear the assignment in the same transition rather than a separate
  // step, so an assignee's board never shows a room they've finished.
  const updated = await tx.room.update({
    where: { id: roomId },
    data: { status: to, ...(to === "READY" ? { assignedToUserId: null, assignedToStaffId: null } : {}) },
  });

  if (to === "INSPECTION") {
    await publishEvent(tx, tenantId, "room.awaiting_inspection", { roomId, roomLabel: updated.label, propertyId: updated.propertyId, sequence: Date.now() });
  }

  if (to === "READY") {
    await publishEvent(tx, tenantId, "room.ready", {
      roomId,
      roomLabel: updated.label,
    });

    // Phase 3 (shared workforce foundation, 2026-08-31) — the task this
    // room's WorkAssignment represents is done the instant it passes
    // inspection, same moment its own assignedToStaffId is cleared above.
    await closeWorkAssignmentsForEntity(tx, tenantId, "room", roomId, "COMPLETED");

    // Productivity is credited to whoever was assigned the task, not
    // whoever happened to click "pass" — a GM inspecting a room a
    // housekeeper actually cleaned shouldn't take credit for the clean.
    // If nobody was ever assigned, there's no honest attribution to make,
    // so nothing is logged rather than guessing. StaffActivityLog itself
    // is still User-keyed (a wider migration than this pass attempts —
    // see the schema comment on Room.assignedToStaffId), so a login-less
    // assignee's clean is honestly not logged here either, same
    // "nothing to guess" principle one step further.
    const assigneeUserId = room.assignedToStaffId
      ? (await tx.staff.findUnique({ where: { id: room.assignedToStaffId }, select: { userId: true } }))?.userId
      : room.assignedToUserId;
    if (assigneeUserId) {
      await logStaffActivity(tx, {
        tenantId,
        propertyId: room.propertyId,
        userId: assigneeUserId,
        action: "room.cleaned",
        refLabel: `Room ${updated.label}`,
      });
    }
  }

  return updated;
}

// Runs in whichever transaction is passed in, when the caller already has
// one open (see reservationService.ts's check-in/check-out, which need the
// room status change to land atomically with the reservation transition
// itself — not as a separate, eventually-consistent step). Opens its own
// when called standalone (every other caller, including the reservation
// event subscriber's now-redundant, harmless double-application of the
// same transition).
async function transitionRoomStatus(
  tenantId: string,
  roomId: string,
  to: RoomStatus,
  tx?: Prisma.TransactionClient,
  contextPropertyId?: string,
) {
  if (tx) return runTransition(tx, tenantId, roomId, to, contextPropertyId);
  return withTenant(tenantId, (freshTx) => runTransition(freshTx, tenantId, roomId, to, contextPropertyId));
}

export const startCleaning = (tenantId: string, roomId: string, contextPropertyId?: string) =>
  transitionRoomStatus(tenantId, roomId, "CLEANING", undefined, contextPropertyId);

export const submitForInspection = (tenantId: string, roomId: string, contextPropertyId?: string) =>
  transitionRoomStatus(tenantId, roomId, "INSPECTION", undefined, contextPropertyId);

export const passInspection = (tenantId: string, roomId: string, contextPropertyId?: string) =>
  transitionRoomStatus(tenantId, roomId, "READY", undefined, contextPropertyId);

export const failInspection = (tenantId: string, roomId: string, contextPropertyId?: string) =>
  transitionRoomStatus(tenantId, roomId, "CLEANING", undefined, contextPropertyId);

export const flagOutOfService = (tenantId: string, roomId: string, contextPropertyId?: string) =>
  transitionRoomStatus(tenantId, roomId, "OUT_OF_SERVICE", undefined, contextPropertyId);

// Unplanned — a broken AC, a flood — as opposed to flagOutOfService's
// planned unavailability (renovation). Both return to DIRTY, not READY,
// once resolved: the room still needs a real cleaning pass first.
//
// The one real behavioral difference between the two flags: OUT_OF_ORDER
// requires a reason and automatically opens a real MaintenanceTask for
// the room, in the same transaction as the status change — something's
// actually broken, so there's always a genuine repair to track. OOS has
// no such requirement since it's a deliberate, already-understood
// unavailability (a renovation, a seasonal closure), not a fault to fix.
export async function flagOutOfOrder(tenantId: string, roomId: string, reason: string, reportedByStaffId?: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const updated = await runTransition(tx, tenantId, roomId, "OUT_OF_ORDER", contextPropertyId);
    await createMaintenanceTask(tenantId, { propertyId: updated.propertyId, roomId, description: reason, reportedByStaffId }, tx);
    return updated;
  });
}

export const markBackInService = (tenantId: string, roomId: string, contextPropertyId?: string) =>
  transitionRoomStatus(tenantId, roomId, "DIRTY", undefined, contextPropertyId);

// Called synchronously from reservationService.ts's own transaction (via
// the tx param) the instant a guest checks in/out — not just reactively
// from the event subscriber below, which would otherwise leave a real gap
// where the room's displayed status lags behind the reservation's until a
// separate async consumer happens to catch up. The subscriber still calls
// these too, with no tx of its own — a harmless, already-tolerated no-op
// once the synchronous call has already made the transition (see
// InvalidRoomStatusTransitionError handling in reservationEventSubscriber.ts).
export const markOccupied = (tenantId: string, roomId: string, tx?: Prisma.TransactionClient) =>
  transitionRoomStatus(tenantId, roomId, "OCCUPIED", tx);

export const markDirty = (tenantId: string, roomId: string, tx?: Prisma.TransactionClient) =>
  transitionRoomStatus(tenantId, roomId, "DIRTY", tx);

export class RoomAssigneePropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`That staff member is not assigned to property ${propertyId}`);
  }
}

// A supervisor (OWNER/GM) assigns a room's current cleaning task to a
// housekeeping staff member. Not a permanent owner of the room — just
// who's responsible for it right now. Pass staffId: null to unassign.
// Phase 2 (staff-linking pattern extension, 2026-08-31) — now takes a
// Staff id (assignedToStaffId), not a User id, so a housekeeper with no
// login account can be assigned; assignedToUserId is left null going
// forward (deprecated, see its own schema comment).
export async function assignRoom(
  tenantId: string,
  roomId: string,
  staffId: string | null,
  contextPropertyId?: string,
  assignedByStaffId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const room = await tx.room.findUniqueOrThrow({ where: { id: roomId }, select: { propertyId: true } });
    assertPropertyContextMatch(room.propertyId, contextPropertyId);

    if (staffId) {
      const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { primaryPropertyId: true } });
      if (staff.primaryPropertyId && staff.primaryPropertyId !== room.propertyId) {
        throw new RoomAssigneePropertyMismatchError(room.propertyId);
      }
    }

    const updated = await tx.room.update({ where: { id: roomId }, data: { assignedToStaffId: staffId } });

    // Phase 3 (shared workforce foundation, 2026-08-31) — keep the
    // cross-BU WorkAssignment index in sync with this domain's own
    // assignedToStaffId write, inside the same transaction.
    await syncWorkAssignmentForEntity(tx, {
      tenantId,
      propertyId: room.propertyId,
      businessUnitId: "accommodation",
      assignedEntityType: "room",
      assignedEntityId: roomId,
      staffId,
      assignedByStaffId,
    });

    return updated;
  });
}
