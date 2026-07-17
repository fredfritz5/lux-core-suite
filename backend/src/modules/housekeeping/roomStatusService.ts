import { RoomStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidRoomStatusTransition } from "./roomStatusStateMachine.js";

async function transitionRoomStatus(tenantId: string, roomId: string, to: RoomStatus) {
  return withTenant(tenantId, async (tx) => {
    const room = await tx.room.findUniqueOrThrow({ where: { id: roomId } });
    assertValidRoomStatusTransition(room.status, to);
    return tx.room.update({ where: { id: roomId }, data: { status: to } });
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

export const markBackInService = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "DIRTY");

// The next two are never called from a route — only from the reservation
// event subscriber, reacting to a guest actually checking in/out.
export const markOccupied = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "OCCUPIED");

export const markDirty = (tenantId: string, roomId: string) =>
  transitionRoomStatus(tenantId, roomId, "DIRTY");
