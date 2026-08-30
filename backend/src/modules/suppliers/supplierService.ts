import { PurchaseOrderStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidPurchaseOrderTransition } from "./purchaseOrderStateMachine.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { recordMovement } from "../inventory/inventoryService.js";

export async function listSuppliers(tenantId: string, businessUnitId?: string) {
  return withTenant(tenantId, (tx) => tx.supplier.findMany({ where: { businessUnitId }, orderBy: { name: "asc" } }));
}

export async function createSupplier(
  tenantId: string,
  input: {
    name: string;
    phone?: string;
    email?: string;
    category: "FOOD" | "LINEN" | "MAINTENANCE" | "OTHER";
    businessUnitId?: string;
  },
) {
  return withTenant(tenantId, (tx) => tx.supplier.create({ data: { tenantId, ...input } }));
}

export async function listPurchaseOrders(tenantId: string, propertyId?: string, businessUnitId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.purchaseOrder.findMany({
      where: { propertyId, businessUnitId },
      include: { supplier: true, inventoryItem: { select: { id: true, name: true, unit: true } } },
      orderBy: { createdAt: "desc" },
    }),
  );
}

export async function createPurchaseOrder(
  tenantId: string,
  // inventoryItemId/quantity are both optional (Restaurant Business Unit
  // Program, Phase 11) — every caller that omits them gets exactly
  // today's free-text-only behavior (no stock effect on markReceived).
  // Kept single-item, not a line-items array — see PurchaseOrder's schema
  // comment for why a real multi-line PO system is a separate, later
  // redesign.
  input: {
    propertyId: string;
    supplierId: string;
    description: string;
    amount: number;
    inventoryItemId?: string;
    quantity?: number;
    businessUnitId?: string;
  },
) {
  return withTenant(tenantId, (tx) => tx.purchaseOrder.create({ data: { tenantId, ...input } }));
}

async function transitionPurchaseOrder(tenantId: string, orderId: string, to: PurchaseOrderStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: orderId } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    assertValidPurchaseOrderTransition(order.status, to);
    const updated = await tx.purchaseOrder.update({ where: { id: orderId }, data: { status: to } });

    // Restaurant Business Unit Program, Phase 11 — a PO that names which
    // InventoryItem and how much of it, auto-credits that stock the
    // moment it's marked received, instead of staff double-entering what
    // the PO itself already says arrived via the separate "Receive
    // stock" action on the Inventory page.
    if (to === "RECEIVED" && order.inventoryItemId && order.quantity) {
      await recordMovement(
        tx,
        tenantId,
        order.inventoryItemId,
        "RECEIVED",
        Math.abs(Number(order.quantity)),
        { note: `Purchase order ${order.id} received` },
        order.propertyId,
      );
    }

    return updated;
  });
}

export const markOrdered = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionPurchaseOrder(tenantId, orderId, "ORDERED", contextPropertyId);

export const markReceived = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionPurchaseOrder(tenantId, orderId, "RECEIVED", contextPropertyId);

export const markPaid = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionPurchaseOrder(tenantId, orderId, "PAID", contextPropertyId);
