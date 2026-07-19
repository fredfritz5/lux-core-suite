import { LaundryStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidLaundryTransition } from "./laundryStateMachine.js";

export async function listLaundryRequests(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.laundryRequest.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { room: true },
      orderBy: { createdAt: "desc" },
    }),
  );
}

export async function createLaundryRequest(
  tenantId: string,
  input: { propertyId: string; roomId: string; itemsDescription: string },
) {
  return withTenant(tenantId, (tx) => tx.laundryRequest.create({ data: { tenantId, ...input } }));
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
