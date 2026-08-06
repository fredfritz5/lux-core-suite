import { LaundryStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidLaundryTransition } from "./laundryStateMachine.js";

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

async function transitionLaundryRequest(tenantId: string, requestId: string, to: LaundryStatus) {
  return withTenant(tenantId, async (tx) => {
    const request = await tx.laundryRequest.findUniqueOrThrow({ where: { id: requestId } });
    assertValidLaundryTransition(request.status, to);
    return tx.laundryRequest.update({ where: { id: requestId }, data: { status: to } });
  });
}

export const startLaundry = (tenantId: string, requestId: string) =>
  transitionLaundryRequest(tenantId, requestId, "IN_PROGRESS");

export const markLaundryReady = (tenantId: string, requestId: string) =>
  transitionLaundryRequest(tenantId, requestId, "READY");

export const markLaundryDelivered = (tenantId: string, requestId: string) =>
  transitionLaundryRequest(tenantId, requestId, "DELIVERED");
