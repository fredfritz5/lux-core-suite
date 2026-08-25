import type { RestaurantTableStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// Phase D2 — every model in this file now carries a real, required
// propertyId (see the D2 pre-flight audit + migration). Object-level
// routes (update/delete) fetch first and assertPropertyContextMatch
// before mutating, same pattern as every D1 module. Create routes take
// propertyId as an explicit, already-resolved argument (the route layer
// derives it from Property Context — see restaurantRoutes.ts) rather
// than trusting a client-supplied value in the body.
export class ParentPropertyMismatchError extends Error {}

// --- Dining Areas ---

export function listDiningAreas(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantDiningArea.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { tables: true } } },
    }),
  );
}

export function createDiningArea(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantDiningArea.create({
      data: { tenantId, propertyId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateDiningArea(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.restaurantDiningArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.restaurantDiningArea.update({ where: { id }, data: input });
  });
}

export class DiningAreaHasTablesError extends Error {}

export async function deleteDiningArea(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.restaurantDiningArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const tableCount = await tx.restaurantTable.count({ where: { diningAreaId: id } });
    if (tableCount > 0) throw new DiningAreaHasTablesError(id);
    await tx.restaurantDiningArea.delete({ where: { id } });
  });
}

// --- Tables ---

export function listTables(tenantId: string, diningAreaId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantTable.findMany({
      where: { tenantId, diningAreaId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { diningArea: { select: { id: true, name: true } } },
    }),
  );
}

export function createTable(
  tenantId: string,
  propertyId: string,
  input: { diningAreaId: string; name: string; capacity: number; minCapacity?: number; displayOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const diningArea = await tx.restaurantDiningArea.findUniqueOrThrow({ where: { id: input.diningAreaId }, select: { propertyId: true } });
    if (diningArea.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.restaurantTable.create({
      data: {
        tenantId,
        propertyId,
        diningAreaId: input.diningAreaId,
        name: input.name,
        capacity: input.capacity,
        minCapacity: input.minCapacity,
        displayOrder: input.displayOrder ?? 0,
      },
    });
  });
}

export async function updateTable(
  tenantId: string,
  id: string,
  input: { name?: string; capacity?: number; minCapacity?: number; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.restaurantTable.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.restaurantTable.update({ where: { id }, data: input });
  });
}

// Any authorized status change is allowed directly — deliberately no
// transition state machine this phase (matches "do not overcomplicate the
// state machine yet").
export async function setTableStatus(tenantId: string, id: string, status: RestaurantTableStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.restaurantTable.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.restaurantTable.update({ where: { id }, data: { status } });
  });
}

export async function deleteTable(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.restaurantTable.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.restaurantTable.delete({ where: { id } });
  });
}

// --- Dashboard ---
// Deliberately no revenue/order metrics — Orders don't exist yet this
// phase, and fabricating financial numbers with no underlying transaction
// data was explicitly ruled out.
export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [diningAreaCount, tables, categoryCount, itemCount, availableItemCount] = await Promise.all([
      tx.restaurantDiningArea.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.restaurantTable.findMany({ where: { tenantId, propertyId, isActive: true }, select: { status: true } }),
      tx.restaurantMenuCategory.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.restaurantMenuItem.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.restaurantMenuItem.count({ where: { tenantId, propertyId, isActive: true, isAvailable: true } }),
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
