import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { recordMovement } from "../inventory/inventoryService.js";

// Phase 5 (inventory: stock counts, transfers, equipment, 2026-08-31) —
// see the schema comment on StockCount for the design reasoning. A
// variance beyond this ratio of the expected quantity requires a reason
// before it can be recorded (the brief's own "require a reason for
// significant variances") — a product threshold, not a data-shape one,
// so it lives here rather than as a DB constraint.
const VARIANCE_REASON_THRESHOLD_RATIO = 0.1;

export class VarianceReasonRequiredError extends Error {
  constructor() {
    super("A reason is required for a variance this large.");
  }
}

export class StockCountAlreadyFinalizedError extends Error {
  constructor() {
    super("This stock count has already been completed or cancelled.");
  }
}

const countInclude = {
  countedBy: { select: { id: true, fullName: true } },
  lines: { include: { item: { select: { id: true, name: true, unit: true } } } },
} as const;

export function listStockCounts(
  tenantId: string,
  filters: { propertyId?: string; businessUnitId?: string; status?: "IN_PROGRESS" | "COMPLETED" | "CANCELLED" } = {},
) {
  return withTenant(tenantId, (tx) =>
    tx.stockCount.findMany({
      where: { propertyId: filters.propertyId, businessUnitId: filters.businessUnitId, status: filters.status },
      include: { countedBy: { select: { id: true, fullName: true } }, _count: { select: { lines: true } } },
      orderBy: { startedAt: "desc" },
    }),
  );
}

export async function getStockCount(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const count = await tx.stockCount.findUniqueOrThrow({ where: { id }, include: countInclude });
    assertPropertyContextMatch(count.propertyId, contextPropertyId);
    return count;
  });
}

// Snapshots every InventoryItem currently matching propertyId (+
// businessUnitId, when given) as one StockCountLine each, with
// expectedQuantity frozen at whatever currentQuantity was the instant
// the count started — the whole point of a stocktake is comparing
// against what the system believed then, not a moving target re-read
// later.
export async function startStockCount(
  tenantId: string,
  input: { propertyId: string; businessUnitId?: string; countedByStaffId?: string; notes?: string },
) {
  return withTenant(tenantId, async (tx) => {
    const items = await tx.inventoryItem.findMany({
      where: { propertyId: input.propertyId, businessUnitId: input.businessUnitId },
      select: { id: true, currentQuantity: true },
    });

    const count = await tx.stockCount.create({
      data: {
        tenantId,
        propertyId: input.propertyId,
        businessUnitId: input.businessUnitId,
        countedByStaffId: input.countedByStaffId,
        notes: input.notes,
      },
    });

    if (items.length > 0) {
      await tx.stockCountLine.createMany({
        data: items.map((item) => ({
          tenantId,
          stockCountId: count.id,
          itemId: item.id,
          expectedQuantity: item.currentQuantity,
        })),
      });
    }

    return tx.stockCount.findUniqueOrThrow({ where: { id: count.id }, include: countInclude });
  });
}

export async function recordCountedQuantity(
  tenantId: string,
  stockCountId: string,
  itemId: string,
  actualQuantity: number,
  varianceReason: string | undefined,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const count = await tx.stockCount.findUniqueOrThrow({ where: { id: stockCountId } });
    assertPropertyContextMatch(count.propertyId, contextPropertyId);
    if (count.status !== "IN_PROGRESS") throw new StockCountAlreadyFinalizedError();

    const line = await tx.stockCountLine.findFirstOrThrow({ where: { stockCountId, itemId } });
    const expected = Number(line.expectedQuantity);
    const variance = actualQuantity - expected;
    const ratio = expected > 0 ? Math.abs(variance) / expected : actualQuantity > 0 ? 1 : 0;
    if (ratio > VARIANCE_REASON_THRESHOLD_RATIO && !varianceReason) {
      throw new VarianceReasonRequiredError();
    }

    return tx.stockCountLine.update({
      where: { id: line.id },
      data: { actualQuantity, variance, varianceReason },
      include: { item: { select: { id: true, name: true, unit: true } } },
    });
  });
}

// Writes a real STOCK_COUNT InventoryMovement (through the same
// recordMovement choke point every other mutation uses — a stocktake is
// not a second way to change stock) for every line whose actual
// differs from expected, then marks the count COMPLETED. Lines never
// given an actual quantity are left alone (uncounted, not assumed zero).
export async function completeStockCount(tenantId: string, stockCountId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const count = await tx.stockCount.findUniqueOrThrow({ where: { id: stockCountId }, include: { lines: true } });
    assertPropertyContextMatch(count.propertyId, contextPropertyId);
    if (count.status !== "IN_PROGRESS") throw new StockCountAlreadyFinalizedError();

    for (const line of count.lines) {
      if (line.actualQuantity === null) continue;
      const variance = Number(line.variance ?? 0);
      if (variance === 0) continue;
      await recordMovement(
        tx,
        tenantId,
        line.itemId,
        "STOCK_COUNT",
        variance,
        { note: `Stock count ${count.id}${line.varianceReason ? ` — ${line.varianceReason}` : ""}` },
        contextPropertyId,
      );
    }

    return tx.stockCount.update({ where: { id: stockCountId }, data: { status: "COMPLETED", completedAt: new Date() }, include: countInclude });
  });
}

export async function cancelStockCount(tenantId: string, stockCountId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const count = await tx.stockCount.findUniqueOrThrow({ where: { id: stockCountId } });
    assertPropertyContextMatch(count.propertyId, contextPropertyId);
    if (count.status !== "IN_PROGRESS") throw new StockCountAlreadyFinalizedError();
    return tx.stockCount.update({ where: { id: stockCountId }, data: { status: "CANCELLED" } });
  });
}
