import type { RestaurantTableStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";

// --- Dining Areas ---

export function listDiningAreas(tenantId: string) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantDiningArea.findMany({
      where: { tenantId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { tables: true } } },
    }),
  );
}

export function createDiningArea(tenantId: string, input: { name: string; description?: string; displayOrder?: number }) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantDiningArea.create({
      data: { tenantId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export function updateDiningArea(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean },
) {
  return withTenant(tenantId, (tx) => tx.restaurantDiningArea.update({ where: { id }, data: input }));
}

export class DiningAreaHasTablesError extends Error {}

export async function deleteDiningArea(tenantId: string, id: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const tableCount = await tx.restaurantTable.count({ where: { diningAreaId: id } });
    if (tableCount > 0) throw new DiningAreaHasTablesError(id);
    await tx.restaurantDiningArea.delete({ where: { id } });
  });
}

// --- Tables ---

export function listTables(tenantId: string, diningAreaId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantTable.findMany({
      where: { tenantId, diningAreaId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { diningArea: { select: { id: true, name: true } } },
    }),
  );
}

export function createTable(
  tenantId: string,
  input: { diningAreaId: string; name: string; capacity: number; minCapacity?: number; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantTable.create({
      data: {
        tenantId,
        diningAreaId: input.diningAreaId,
        name: input.name,
        capacity: input.capacity,
        minCapacity: input.minCapacity,
        displayOrder: input.displayOrder ?? 0,
      },
    }),
  );
}

export function updateTable(
  tenantId: string,
  id: string,
  input: { name?: string; capacity?: number; minCapacity?: number; displayOrder?: number; isActive?: boolean },
) {
  return withTenant(tenantId, (tx) => tx.restaurantTable.update({ where: { id }, data: input }));
}

// Any authorized status change is allowed directly — deliberately no
// transition state machine this phase (matches "do not overcomplicate the
// state machine yet").
export function setTableStatus(tenantId: string, id: string, status: RestaurantTableStatus) {
  return withTenant(tenantId, (tx) => tx.restaurantTable.update({ where: { id }, data: { status } }));
}

export function deleteTable(tenantId: string, id: string) {
  return withTenant(tenantId, (tx) => tx.restaurantTable.delete({ where: { id } }));
}

// --- Dashboard ---
// Deliberately no revenue/order metrics — Orders don't exist yet this
// phase, and fabricating financial numbers with no underlying transaction
// data was explicitly ruled out.
export async function getDashboardStats(tenantId: string) {
  return withTenant(tenantId, async (tx) => {
    const [diningAreaCount, tables, categoryCount, itemCount, availableItemCount] = await Promise.all([
      tx.restaurantDiningArea.count({ where: { tenantId, isActive: true } }),
      tx.restaurantTable.findMany({ where: { tenantId, isActive: true }, select: { status: true } }),
      tx.restaurantMenuCategory.count({ where: { tenantId, isActive: true } }),
      tx.restaurantMenuItem.count({ where: { tenantId, isActive: true } }),
      tx.restaurantMenuItem.count({ where: { tenantId, isActive: true, isAvailable: true } }),
    ]);

    const tableStatusCounts: Record<RestaurantTableStatus, number> = {
      AVAILABLE: 0,
      OCCUPIED: 0,
      RESERVED: 0,
      CLEANING: 0,
      OUT_OF_SERVICE: 0,
    };
    for (const t of tables) tableStatusCounts[t.status]++;

    return {
      diningAreaCount,
      tableCount: tables.length,
      tableStatusCounts,
      menuCategoryCount: categoryCount,
      menuItemCount: itemCount,
      menuItemAvailableCount: availableItemCount,
    };
  });
}
