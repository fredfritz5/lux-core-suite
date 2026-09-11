import { PurchaseOrderStatus, Prisma } from "@prisma/client";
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

// --- SupplierItem: multi-supplier-per-item ---

export async function listSupplierItems(tenantId: string, filters: { supplierId?: string; inventoryItemId?: string } = {}) {
  return withTenant(tenantId, (tx) =>
    tx.supplierItem.findMany({
      where: { supplierId: filters.supplierId, inventoryItemId: filters.inventoryItemId },
      include: { supplier: { select: { id: true, name: true } }, inventoryItem: { select: { id: true, name: true, unit: true } } },
      orderBy: [{ isPreferred: "desc" }, { createdAt: "asc" }],
    }),
  );
}

// One row per (supplier, item) pair — @@unique enforces that, so this is
// a real upsert, not create-or-fail. isPreferred = true unsets every
// other supplier's preferred flag for the same item first, inside the
// same transaction, since "preferred supplier" only makes sense as
// at-most-one-per-item.
export async function upsertSupplierItem(
  tenantId: string,
  input: {
    supplierId: string;
    inventoryItemId: string;
    supplierSku?: string;
    unitCost?: number;
    leadTimeDays?: number;
    isPreferred?: boolean;
  },
) {
  return withTenant(tenantId, async (tx) => {
    if (input.isPreferred) {
      await tx.supplierItem.updateMany({ where: { inventoryItemId: input.inventoryItemId }, data: { isPreferred: false } });
    }
    const row = await tx.supplierItem.upsert({
      where: { supplierId_inventoryItemId: { supplierId: input.supplierId, inventoryItemId: input.inventoryItemId } },
      create: { tenantId, ...input },
      update: {
        supplierSku: input.supplierSku,
        unitCost: input.unitCost,
        leadTimeDays: input.leadTimeDays,
        isPreferred: input.isPreferred,
      },
    });
    // Keeps InventoryItem.supplierId's existing "denormalized preferred
    // supplier" role in sync — every place that already reads it (item
    // lists, receiving forms) keeps working exactly as before this table
    // existed.
    if (input.isPreferred) {
      await tx.inventoryItem.update({ where: { id: input.inventoryItemId }, data: { supplierId: input.supplierId } });
    }
    return row;
  });
}

export async function deleteSupplierItem(tenantId: string, id: string) {
  return withTenant(tenantId, (tx) => tx.supplierItem.delete({ where: { id } }));
}

// Phase D-inventory — the backfill the Phase 0 migration itself
// couldn't do (SupplierItem didn't exist before it): for every
// InventoryItem that already has a single InventoryItem.supplierId set
// (the old, pre-SupplierItem way of naming a supplier) but has no
// SupplierItem row for that pair yet, create one — marked preferred,
// since it's exactly the supplier that was already "the" supplier for
// that item. Idempotent (safe to call repeatedly — a real UI button,
// not a one-shot migration script, since new items keep needing this
// as they're created with just a supplierId and no roster entry).
export async function backfillSupplierItems(tenantId: string, businessUnitId?: string) {
  return withTenant(tenantId, async (tx) => {
    const items = await tx.inventoryItem.findMany({
      where: { businessUnitId, supplierId: { not: null } },
      select: { id: true, supplierId: true, unitCost: true },
    });

    const created: { supplierId: string; inventoryItemId: string }[] = [];
    for (const item of items) {
      if (!item.supplierId) continue;
      const existing = await tx.supplierItem.findUnique({
        where: { supplierId_inventoryItemId: { supplierId: item.supplierId, inventoryItemId: item.id } },
      });
      if (existing) continue;
      await tx.supplierItem.create({
        data: {
          tenantId,
          supplierId: item.supplierId,
          inventoryItemId: item.id,
          unitCost: item.unitCost ?? undefined,
          isPreferred: true,
        },
      });
      created.push({ supplierId: item.supplierId, inventoryItemId: item.id });
    }
    return created;
  });
}

// --- Purchase orders ---

const purchaseOrderInclude = {
  supplier: true,
  inventoryItem: { select: { id: true, name: true, unit: true } },
  requestedBy: { select: { id: true, fullName: true } },
  lines: { include: { inventoryItem: { select: { id: true, name: true, unit: true } } } },
} as const;

export async function listPurchaseOrders(tenantId: string, propertyId?: string, businessUnitId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.purchaseOrder.findMany({
      where: { propertyId, businessUnitId },
      include: purchaseOrderInclude,
      orderBy: { createdAt: "desc" },
    }),
  );
}

export async function createPurchaseOrder(
  tenantId: string,
  input: {
    propertyId: string;
    supplierId: string;
    description: string;
    // Legacy single-item shape — still fully supported, unchanged.
    amount?: number;
    inventoryItemId?: string;
    quantity?: number;
    businessUnitId?: string;
    requestedByStaffId?: string;
    // Phase D-inventory — a real multi-line PO. When given, `amount` is
    // computed from the lines (quantity × unitCost summed) rather than
    // trusted from the caller, so the two can never disagree.
    lines?: { inventoryItemId: string; quantity: number; unitCost: number }[];
  },
) {
  const { lines, ...rest } = input;
  return withTenant(tenantId, (tx) => {
    const amount = lines && lines.length > 0 ? lines.reduce((sum, l) => sum + l.quantity * l.unitCost, 0) : (rest.amount ?? 0);
    return tx.purchaseOrder.create({
      data: {
        tenantId,
        ...rest,
        amount,
        lines:
          lines && lines.length > 0
            ? {
                create: lines.map((l) => ({
                  tenantId,
                  inventoryItemId: l.inventoryItemId,
                  quantityOrdered: l.quantity,
                  unitCost: l.unitCost,
                })),
              }
            : undefined,
      },
      include: purchaseOrderInclude,
    });
  });
}

async function transitionPurchaseOrder(tenantId: string, orderId: string, to: PurchaseOrderStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const order = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: orderId }, include: { lines: true } });
    assertPropertyContextMatch(order.propertyId, contextPropertyId);
    assertValidPurchaseOrderTransition(order.status, to);

    // Restaurant Business Unit Program, Phase 11 — a legacy single-item
    // PO that names which InventoryItem and how much of it, auto-credits
    // that stock the moment it's marked received.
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

    // Phase D-inventory — a multi-line PO marked received in one go
    // (rather than line by line via receivePurchaseOrderLine) receives
    // every remaining line in full.
    if (to === "RECEIVED" && order.lines.length > 0) {
      for (const line of order.lines) {
        const remaining = Number(line.quantityOrdered) - Number(line.quantityReceived);
        if (remaining <= 0) continue;
        await receiveLineInTx(tx, tenantId, line, remaining);
      }
    }

    // Phase D-inventory — the missing finance link: paying a PO now
    // creates a real Expense row (category SUPPLIES) and points the PO
    // at it, instead of a payment status with no ledger effect.
    let expenseId = order.expenseId ?? undefined;
    if (to === "PAID" && !expenseId) {
      const expense = await tx.expense.create({
        data: {
          tenantId,
          propertyId: order.propertyId,
          category: "SUPPLIES",
          description: order.description,
          amount: order.amount,
          businessUnitId: order.businessUnitId,
        },
      });
      expenseId = expense.id;
    }

    return tx.purchaseOrder.update({ where: { id: orderId }, data: { status: to, expenseId }, include: purchaseOrderInclude });
  });
}

export const markOrdered = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionPurchaseOrder(tenantId, orderId, "ORDERED", contextPropertyId);

export const markReceived = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionPurchaseOrder(tenantId, orderId, "RECEIVED", contextPropertyId);

export const markPaid = (tenantId: string, orderId: string, contextPropertyId?: string) =>
  transitionPurchaseOrder(tenantId, orderId, "PAID", contextPropertyId);

// Shared by both the per-line receive route and markReceived's
// "receive every remaining line" path — always inside an existing
// transaction, so a partial receive is never left half-applied.
async function receiveLineInTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  line: { id: string; purchaseOrderId: string; inventoryItemId: string; unitCost: Prisma.Decimal },
  quantity: number,
) {
  await tx.purchaseOrderLine.update({ where: { id: line.id }, data: { quantityReceived: { increment: quantity } } });
  const order = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: line.purchaseOrderId }, select: { supplierId: true, propertyId: true } });

  await recordMovement(
    tx,
    tenantId,
    line.inventoryItemId,
    "RECEIVED",
    Math.abs(quantity),
    { note: `Purchase order line ${line.id} received` },
    order.propertyId,
  );

  const unitCost = line.unitCost;

  // Keeps the InventoryItem's own current unitCost fresh with the latest
  // purchase price, and records this as the item's newest known price
  // from this supplier via the same upsert the manual "Manage suppliers"
  // UI uses.
  await tx.inventoryItem.update({ where: { id: line.inventoryItemId }, data: { unitCost } });
  await tx.supplierItem.upsert({
    where: { supplierId_inventoryItemId: { supplierId: order.supplierId, inventoryItemId: line.inventoryItemId } },
    create: {
      tenantId,
      supplierId: order.supplierId,
      inventoryItemId: line.inventoryItemId,
      unitCost,
      lastPurchasedAt: new Date(),
      lastPurchasePrice: unitCost,
    },
    update: { lastPurchasedAt: new Date(), lastPurchasePrice: unitCost },
  });
}

export class PurchaseOrderLineOverReceiveError extends Error {
  constructor() {
    super("Can't receive more than what was ordered on this line.");
  }
}

// Partial receiving — a delivery that only brings part of one line's
// ordered quantity. Once every line on the parent PO is fully received,
// the PO itself is auto-advanced to RECEIVED (only from ORDERED, same
// gate the state machine already enforces for the single-item path).
export async function receivePurchaseOrderLine(tenantId: string, lineId: string, quantity: number, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const line = await tx.purchaseOrderLine.findUniqueOrThrow({ where: { id: lineId }, include: { purchaseOrder: true } });
    assertPropertyContextMatch(line.purchaseOrder.propertyId, contextPropertyId);
    const remaining = Number(line.quantityOrdered) - Number(line.quantityReceived);
    if (quantity > remaining) throw new PurchaseOrderLineOverReceiveError();

    await receiveLineInTx(tx, tenantId, line, quantity);

    const allLines = await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: line.purchaseOrderId } });
    const allReceived = allLines.every((l) => Number(l.quantityReceived) >= Number(l.quantityOrdered));
    if (allReceived && line.purchaseOrder.status === "ORDERED") {
      await tx.purchaseOrder.update({ where: { id: line.purchaseOrderId }, data: { status: "RECEIVED" } });
    }

    return tx.purchaseOrder.findUniqueOrThrow({ where: { id: line.purchaseOrderId }, include: purchaseOrderInclude });
  });
}

export class PurchaseOrderLineOverReturnError extends Error {
  constructor() {
    super("Can't return more than what was received on this line.");
  }
}

// A received line sent back (wrong item, damaged on arrival) — writes a
// real PURCHASE_RETURN movement (distinct from inventoryService's
// generic RETURN_TO_SUPPLIER, which has no PO line to attribute to) and
// walks quantityReceived back down so the line's own received total
// stays honest.
export async function returnPurchaseOrderLine(tenantId: string, lineId: string, quantity: number, note?: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const line = await tx.purchaseOrderLine.findUniqueOrThrow({ where: { id: lineId }, include: { purchaseOrder: true } });
    assertPropertyContextMatch(line.purchaseOrder.propertyId, contextPropertyId);
    if (quantity > Number(line.quantityReceived)) throw new PurchaseOrderLineOverReturnError();

    await tx.purchaseOrderLine.update({ where: { id: lineId }, data: { quantityReceived: { decrement: quantity } } });
    await recordMovement(
      tx,
      tenantId,
      line.inventoryItemId,
      "PURCHASE_RETURN",
      -Math.abs(quantity),
      { note: note ?? `Returned against purchase order line ${line.id}` },
      line.purchaseOrder.propertyId,
    );

    return tx.purchaseOrderLine.findUniqueOrThrow({ where: { id: lineId } });
  });
}
