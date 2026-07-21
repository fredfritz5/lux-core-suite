import { RoomStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidRoomStatusTransition } from "./roomStatusStateMachine.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { logStaffActivity } from "../../shared/staffActivity/staffActivityLog.js";

async function transitionRoomStatus(tenantId: string, roomId: string, to: RoomStatus) {
  return withTenant(tenantId, async (tx) => {
    const room = await tx.room.findUniqueOrThrow({ where: { id: roomId } });
    assertValidRoomStatusTransition(room.status, to);

    // A room passing inspection means its current cleaning task is done —
    // clear the assignment in the same transition rather than a separate
    // step, so an assignee's board never shows a room they've finished.
    const updated = await tx.room.update({
      where: { id: roomId },
      data: { status: to, ...(to === "READY" ? { assignedToUserId: null } : {}) },
    });

    if (to === "READY") {
      await publishEvent(tx, tenantId, "room.ready", {
        roomId,
        roomLabel: updated.label,
      });

      // Productivity is credited to whoever was assigned the task, not
      // whoever happened to click "pass" — a GM inspecting a room a
      // housekeeper actually cleaned shouldn't take credit for the clean.
      // If nobody was ever assigned, there's no honest attribution to make,
      // so nothing is logged rather than guessing.
      if (room.assignedToUserId) {
        await logStaffActivity(tx, {
          tenantId,
          propertyId: room.propertyId,
          userId: room.assignedToUserId,
          action: "room.cleaned",
          refLabel: `Room ${updated.label}`,
        });
      }
    }

    return updated;
  });
}

export const startCleaning = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "CLEANING");

export const submitForInspection = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "INSPECTION");

export const passInspection = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "READY");

export const failInspection = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "CLEANING");

export const flagOutOfService = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "OUT_OF_SERVICE");

// Unplanned — a broken AC, a flood — as opposed to flagOutOfService's
// planned unavailability (renovation). Both return to DIRTY, not READY,
// once resolved: the room still needs a real cleaning pass first.
export const flagOutOfOrder = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "OUT_OF_ORDER");

export const markBackInService = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "DIRTY");

// The next two are never called from a route — only from the reservation
// event subscriber, reacting to a guest actually checking in/out.
export const markOccupied = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "OCCUPIED");

export const markDirty = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "DIRTY");

// A supervisor (OWNER/GM) assigns a room's current cleaning task to a
// housekeeping staff member. Not a permanent owner of the room — just who's
// responsible for it right now. Pass userId: null to unassign.
export async function assignRoom(tenantId: string, roomId: string, userId: string | null) {
  return withTenant(tenantId, (tx) =>
    tx.room.update({ where: { id: roomId }, data: { assignedToUserId: userId } }),
  );
}
