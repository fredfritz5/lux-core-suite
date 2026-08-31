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

// Phase 4 gap-closure — the "this might already exist" check the brief
// asks for, surfaced before a create attempt rather than only after a
// 409 (a cheap `contains`-style prefix/substring scan across this
// property+Business Unit's own items — not a fuzzy-match engine, just
// enough to catch "Chicken Breast" vs. someone about to type "chicken
// breast 2").
export async function findSimilarInventoryItems(
  tenantId: string,
  propertyId: string,
  businessUnitId: string | undefined,
  name: string,
) {
  return withTenant(tenantId, (tx) =>
    tx.inventoryItem.findMany({
      where: { propertyId, businessUnitId, name: { contains: name, mode: "insensitive" } },
      select: { id: true, name: true, category: true, unit: true, currentQuantity: true, supplier: { select: { name: true } } },
      take: 5,
    }),
  );
}

export class DuplicateInventoryItemError extends Error {
  constructor(name: string) {
    super(`"${name}" already exists for this Business Unit.`);
  }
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
    purchaseUnit?: string;
    unitsPerPurchase?: number;
    trackBatches?: boolean;
  },
) {
  try {
    return await withTenant(tenantId, (tx) => tx.inventoryItem.create({ data: { tenantId, ...input } }));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new DuplicateInventoryItemError(input.name);
    }
    throw error;
  }
}

export async function listInventoryMovements(tenantId: string, itemId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: itemId }, select: { propertyId: true } });
    assertPropertyContextMatch(item.propertyId, contextPropertyId);
    return tx.inventoryMovement.findMany({
      where: { itemId },
      include: { recordedBy: { select: { id: true, email: true } }, recordedByStaff: { select: { id: true, fullName: true } }, batch: true },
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
      include: {
        recordedBy: { select: { id: true, email: true } },
        recordedByStaff: { select: { id: true, fullName: true } },
        item: { select: { id: true, name: true, unit: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  );
}

// FEFO (first expired, first out) drawdown across an item's open batches
// — greedily deducts `quantity` starting from the earliest expiryDate
// (nulls-last, since an unknown expiry shouldn't jump the queue ahead of
// a batch with a real date). Returns the single batch id touched when
// exactly one batch covered the whole deduction (so the movement row can
// link to it directly), or undefined when it split across several (or
// none had enough stock — deliberately not clamped, same "negative is a
// real signal" philosophy recordMovement already documents below).
async function drawDownBatchesFefo(tx: Prisma.TransactionClient, itemId: string, quantity: number): Promise<string | undefined> {
  const batches = await tx.inventoryBatch.findMany({
    where: { itemId, quantityRemaining: { gt: 0 } },
    orderBy: [{ expiryDate: { sort: "asc", nulls: "last" } }, { receivedDate: "asc" }],
  });

  let remaining = quantity;
  const touched: string[] = [];
  for (const batch of batches) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Number(batch.quantityRemaining));
    if (take <= 0) continue;
    await tx.inventoryBatch.update({ where: { id: batch.id }, data: { quantityRemaining: { decrement: take } } });
    touched.push(batch.id);
    remaining -= take;
  }

  return touched.length === 1 ? touched[0] : undefined;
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
  extra: {
    department?: InventoryDepartment;
    note?: string;
    recordedByUserId?: string;
    recordedByStaffId?: string;
    batchNumber?: string;
    expiryDate?: Date;
    supplierId?: string;
  } = {},
  contextPropertyId?: string,
) {
  const before = await tx.inventoryItem.findUniqueOrThrow({ where: { id: itemId } });
  assertPropertyContextMatch(before.propertyId, contextPropertyId);

  const item = await tx.inventoryItem.update({
    where: { id: itemId },
    data: { currentQuantity: { increment: signedQuantity } },
  });

  // Phase 4 (inventory depth, 2026-08-31) — opt-in batch bookkeeping.
  // RECEIVED (positive) opens a new batch; a negative movement (CONSUMED/
  // WASTAGE/etc.) draws down existing batches FEFO. Movements that don't
  // touch a physical unit of stock the guest/staff can point at (a pure
  // ADJUSTED count correction, for instance) don't try to attribute to a
  // batch at all — only RECEIVED and negative movements do.
  let batchId: string | undefined;
  if (before.trackBatches) {
    if (type === "RECEIVED" && signedQuantity > 0) {
      const batch = await tx.inventoryBatch.create({
        data: {
          tenantId,
          itemId,
          batchNumber: extra.batchNumber,
          supplierId: extra.supplierId ?? before.supplierId ?? undefined,
          expiryDate: extra.expiryDate,
          quantityReceived: signedQuantity,
          quantityRemaining: signedQuantity,
        },
      });
      batchId = batch.id;
    } else if (signedQuantity < 0) {
      batchId = await drawDownBatchesFefo(tx, itemId, Math.abs(signedQuantity));
    }
  }

  await tx.inventoryMovement.create({
    data: {
      tenantId,
      itemId,
      type,
      quantity: signedQuantity,
      previousQuantity: before.currentQuantity,
      newQuantity: item.currentQuantity,
      department: extra.department,
      note: extra.note,
      recordedByUserId: extra.recordedByUserId,
      recordedByStaffId: extra.recordedByStaffId,
      batchId,
    },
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
  input: { quantity: number; note?: string; recordedByUserId?: string; recordedByStaffId?: string; batchNumber?: string; expiryDate?: Date },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, (tx) =>
    recordMovement(
      tx,
      tenantId,
      itemId,
      "RECEIVED",
      Math.abs(input.quantity),
      {
        note: input.note,
        recordedByUserId: input.recordedByUserId,
        recordedByStaffId: input.recordedByStaffId,
        batchNumber: input.batchNumber,
        expiryDate: input.expiryDate,
      },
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
  input: { quantity: number; department?: InventoryDepartment; note?: string; recordedByUserId?: string; recordedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, (tx) =>
    recordMovement(
      tx,
      tenantId,
      itemId,
      "CONSUMED",
      -Math.abs(input.quantity),
      { department: input.department, note: input.note, recordedByUserId: input.recordedByUserId, recordedByStaffId: input.recordedByStaffId },
      contextPropertyId,
    ),
  );
}

export async function recordWastage(
  tenantId: string,
  itemId: string,
  input: { quantity: number; note?: string; recordedByUserId?: string; recordedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, (tx) =>
    recordMovement(
      tx,
      tenantId,
      itemId,
      "WASTAGE",
      -Math.abs(input.quantity),
      { note: input.note, recordedByUserId: input.recordedByUserId, recordedByStaffId: input.recordedByStaffId },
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
  input: { delta: number; note?: string; recordedByUserId?: string; recordedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, (tx) =>
    recordMovement(
      tx,
      tenantId,
      itemId,
      "ADJUSTED",
      input.delta,
      { note: input.note, recordedByUserId: input.recordedByUserId, recordedByStaffId: input.recordedByStaffId },
      contextPropertyId,
    ),
  );
}
