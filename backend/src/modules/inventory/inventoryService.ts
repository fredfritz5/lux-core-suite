import { InventoryCategory, InventoryDepartment, InventoryMovementType, Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export async function listInventoryItems(
  tenantId: string,
  filters: { propertyId?: string; category?: InventoryCategory; businessUnitId?: string } = {},
) {
  return withTenant(tenantId, (tx) =>
    tx.inventoryItem.findMany({
      where: { propertyId: filters.propertyId, category: filters.category, businessUnitId: filters.businessUnitId },
      include: { supplier: true },
      orderBy: { name: "asc" },
    }),
  );
}

export async function createInventoryItem(
  tenantId: string,
  input: {
    propertyId: string;
    name: string;
    category?: InventoryCategory;
    unit: string;
    parLevel?: number;
    reorderQuantity?: number;
    supplierId?: string;
    businessUnitId?: string;
  },
) {
  return withTenant(tenantId, (tx) => tx.inventoryItem.create({ data: { tenantId, ...input } }));
}

export async function listInventoryMovements(tenantId: string, itemId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: itemId }, select: { propertyId: true } });
    assertPropertyContextMatch(item.propertyId, contextPropertyId);
    return tx.inventoryMovement.findMany({
      where: { itemId },
      include: { recordedBy: { select: { id: true, email: true } } },
      orderBy: { createdAt: "desc" },
    });
  });
}

// EPIC 1 gap-closure — the "Stock Movements" view: every RECEIVED/
// CONSUMED/ADJUSTED/WASTAGE row across every item owned by one Business
// Unit at one property, newest first. This is what makes stock increases
// and decreases actually visible per BU on their own Inventory page,
// instead of only reachable one item at a time via listInventoryMovements.
export async function listInventoryMovementsForBusinessUnit(
  tenantId: string,
  filters: { businessUnitId: string; propertyId?: string },
) {
  return withTenant(tenantId, (tx) =>
    tx.inventoryMovement.findMany({
      where: {
        item: { businessUnitId: filters.businessUnitId, propertyId: filters.propertyId },
      },
      include: { recordedBy: { select: { id: true, email: true } }, item: { select: { id: true, name: true, unit: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  );
}

// The one place currentQuantity ever changes — every mutation below goes
// through here, inside the same transaction as the InventoryMovement row
// that explains it, so the running total and its audit trail can never
// drift apart. Same discipline already used for Room.status alongside
// reservation transitions.
// Exported (Restaurant Business Unit Program, Phase 11) so
// kitchenService.ts's recipe-driven auto-consumption/reversal can write
// through this exact same choke point, inside its own KitchenOrder
// transaction — the same reasoning recordGenericPayment is called
// directly from kitchenService rather than duplicated.
export async function recordMovement(
  tx: Prisma.TransactionClient,
  tenantId: string,
  itemId: string,
  type: InventoryMovementType,
  signedQuantity: number,
  extra: { department?: InventoryDepartment; note?: string; recordedByUserId?: string } = {},
  contextPropertyId?: string,
) {
  const before = await tx.inventoryItem.findUniqueOrThrow({ where: { id: itemId } });
  assertPropertyContextMatch(before.propertyId, contextPropertyId);

  const item = await tx.inventoryItem.update({
    where: { id: itemId },
    data: { currentQuantity: { increment: signedQuantity } },
  });
  await tx.inventoryMovement.create({
    data: { tenantId, itemId, type, quantity: signedQuantity, ...extra },
  });

  // Fires once, on the crossing from above-par to at-or-below-par — not on
  // every subsequent movement while it stays low, which would spam a
  // notification (and any automation rule watching it) on every single
  // additional consumption logged against an already-known-low item.
  const wasAbovePar = Number(before.currentQuantity) > Number(before.parLevel);
  const isNowAtOrBelowPar = Number(item.currentQuantity) <= Number(item.parLevel);
  if (wasAbovePar && isNowAtOrBelowPar) {
    await publishEvent(tx, tenantId, "inventory.low_stock", {
      itemId: item.id,
      itemName: item.name,
      currentQuantity: item.currentQuantity.toString(),
      parLevel: item.parLevel.toString(),
      unit: item.unit,
      propertyId: item.propertyId,
    });
  }

  return item;
}

export async function receiveStock(
  tenantId: string,
  itemId: string,
  input: { quantity: number; note?: string; recordedByUserId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, (tx) =>
    recordMovement(
      tx,
      tenantId,
      itemId,
      "RECEIVED",
      Math.abs(input.quantity),
      { note: input.note, recordedByUserId: input.recordedByUserId },
      contextPropertyId,
    ),
  );
}

// Consumption and wastage are always entered as "how many did we use/lose"
// — a positive number from whoever's logging it — and turned negative here
// so the caller never has to think about sign. Deliberately not clamped at
// zero: if logged consumption exceeds what's on hand, that's a real signal
// (a missed delivery, a miscount, worse) worth surfacing as negative stock
// rather than silently hiding it at zero.
export async function recordConsumption(
  tenantId: string,
  itemId: string,
  input: { quantity: number; department?: InventoryDepartment; note?: string; recordedByUserId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, (tx) =>
    recordMovement(
      tx,
      tenantId,
      itemId,
      "CONSUMED",
      -Math.abs(input.quantity),
      { department: input.department, note: input.note, recordedByUserId: input.recordedByUserId },
      contextPropertyId,
    ),
  );
}

export async function recordWastage(
  tenantId: string,
  itemId: string,
  input: { quantity: number; note?: string; recordedByUserId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, (tx) =>
    recordMovement(
      tx,
      tenantId,
      itemId,
      "WASTAGE",
      -Math.abs(input.quantity),
      { note: input.note, recordedByUserId: input.recordedByUserId },
      contextPropertyId,
    ),
  );
}

// The one movement type where the caller's number is already signed — an
// adjustment corrects a count in either direction (extra stock turned up,
// or shrinkage), so there's no "which way" to infer the way there is for
// consumption/wastage.
export async function adjustStock(
  tenantId: string,
  itemId: string,
  input: { delta: number; note?: string; recordedByUserId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, (tx) =>
    recordMovement(
      tx,
      tenantId,
      itemId,
      "ADJUSTED",
      input.delta,
      { note: input.note, recordedByUserId: input.recordedByUserId },
      contextPropertyId,
    ),
  );
}
