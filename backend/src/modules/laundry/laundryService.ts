import { LaundryStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidLaundryTransition } from "./laundryStateMachine.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class RoomPropertyMismatchError extends Error {
  constructor(roomId: string, propertyId: string) {
    super(`Room ${roomId} does not belong to property ${propertyId}`);
  }
}

export async function listLaundryRequests(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.laundryRequest.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { room: true, reservation: { include: { guest: true } } },
      orderBy: { createdAt: "desc" },
    }),
  );
}

export async function createLaundryRequest(
  tenantId: string,
  input: { propertyId: string; roomId: string; itemsDescription: string; price?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const room = await tx.room.findUniqueOrThrow({ where: { id: input.roomId }, select: { propertyId: true } });
    if (room.propertyId !== input.propertyId) {
      throw new RoomPropertyMismatchError(input.roomId, input.propertyId);
    }

    // Same attribution as kitchen orders — find whichever stay is
    // currently occupying this room, so a checkout folio can find this
    // charge directly.
    const currentStay = await tx.reservation.findFirst({
      where: { roomId: input.roomId, status: "CHECKED_IN" },
      orderBy: { checkIn: "desc" },
    });

    return tx.laundryRequest.create({
      data: { tenantId, ...input, reservationId: currentStay?.id },
    });
  });
}

async function transitionLaundryRequest(tenantId: string, requestId: string, to: LaundryStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const request = await tx.laundryRequest.findUniqueOrThrow({ where: { id: requestId } });
    assertPropertyContextMatch(request.propertyId, contextPropertyId);
    assertValidLaundryTransition(request.status, to);
    return tx.laundryRequest.update({ where: { id: requestId }, data: { status: to } });
  });
}

export const startLaundry = (tenantId: string, requestId: string, contextPropertyId?: string) =>
  transitionLaundryRequest(tenantId, requestId, "IN_PROGRESS", contextPropertyId);

export const markLaundryReady = (tenantId: string, requestId: string, contextPropertyId?: string) =>
  transitionLaundryRequest(tenantId, requestId, "READY", contextPropertyId);

export const markLaundryDelivered = (tenantId: string, requestId: string, contextPropertyId?: string) =>
  transitionLaundryRequest(tenantId, requestId, "DELIVERED", contextPropertyId);
