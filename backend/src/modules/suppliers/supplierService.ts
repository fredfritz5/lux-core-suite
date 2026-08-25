import { PurchaseOrderStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidPurchaseOrderTransition } from "./purchaseOrderStateMachine.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export async function listSuppliers(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.supplier.findMany({ orderBy: { name: "asc" } }));
}

export async function createSupplier(
  tenantId: string,
  input: { name: string; phone?: string; email?: string; category: "FOOD" | "LINEN" | "MAINTENANCE" | "OTHER" },
) {
  return withTenant(tenantId, (tx) => tx.supplier.create({ data: { tenantId, ...input } }));
}

export async function listPurchaseOrders(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.purchaseOrder.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { supplier: true },
      orderBy: { createdAt: "desc" },
    }),
  );
}

export async function createPurchaseOrder(
  tenantId: string,
  input: { propertyId: string; supplierId: string; description: string; amount: number },
) {
  return withTenant(tenantId, (tx) => tx.purchaseOrder.create({ data: { tenantId, ...input } }));
}

async function transitionPurchaseOrder(tenantId: string, orderId: string, to: PurchaseOrderStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    assertValidPurchaseOrderTransition(order.status, to);
    return tx.purchaseOrder.update({ where: { id: orderId }, data: { status: to } });
  });
}

export const markOrdered = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionPurchaseOrder(tenantId, orderId, "ORDERED", contextPropertyId);

export const markReceived = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionPurchaseOrder(tenantId, orderId, "RECEIVED", contextPropertyId);

export const markPaid = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionPurchaseOrder(tenantId, orderId, "PAID", contextPropertyId);
