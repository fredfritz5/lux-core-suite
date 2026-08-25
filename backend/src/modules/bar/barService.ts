import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

// --- Areas ---

export function listAreas(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.barArea.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { tables: true, seats: true } } },
    }),
  );
}

export function createArea(tenantId: string, propertyId: string, input: { name: string; description?: string; displayOrder?: number }) {
  return withTenant(tenantId, (tx) =>
    tx.barArea.create({
      data: { tenantId, propertyId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateArea(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.barArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.barArea.update({ where: { id }, data: input });
  });
}

// Both tables and seats are independently meaningful operational seating
// positions (a bar-counter stool is a genuinely different guest
// experience from a table), so an area with either can't be deleted
// until both are removed — matches Restaurant's DiningAreaHasTablesError
// pattern, checking two child counts instead of one.
export class AreaHasSeatingError extends Error {}

export async function deleteArea(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.barArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const [tableCount, seatCount] = await Promise.all([
      tx.barTable.count({ where: { areaId: id } }),
      tx.barSeat.count({ where: { areaId: id } }),
    ]);
    if (tableCount > 0 || seatCount > 0) throw new AreaHasSeatingError(id);
    await tx.barArea.delete({ where: { id } });
  });
}

// --- Tables ---

export function listTables(tenantId: string, areaId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.barTable.findMany({
      where: { tenantId, areaId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { area: { select: { id: true, name: true } } },
    }),
  );
}

export function createTable(
  tenantId: string,
  propertyId: string,
  input: { areaId: string; name: string; capacity: number; displayOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const area = await tx.barArea.findUniqueOrThrow({ where: { id: input.areaId }, select: { propertyId: true } });
    if (area.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.barTable.create({
      data: { tenantId, propertyId, areaId: input.areaId, name: input.name, capacity: input.capacity, displayOrder: input.displayOrder ?? 0 },
    });
  });
}

export async function updateTable(
  tenantId: string,
  id: string,
  input: { name?: string; capacity?: number; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.barTable.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.barTable.update({ where: { id }, data: input });
  });
}

export async function deleteTable(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.barTable.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.barTable.delete({ where: { id } });
  });
}

// --- Seats ---

export function listSeats(tenantId: string, areaId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.barSeat.findMany({
      where: { tenantId, areaId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { area: { select: { id: true, name: true } } },
    }),
  );
}

export function createSeat(tenantId: string, propertyId: string, input: { areaId: string; name: string; displayOrder?: number }) {
  return withTenant(tenantId, async (tx) => {
    const area = await tx.barArea.findUniqueOrThrow({ where: { id: input.areaId }, select: { propertyId: true } });
    if (area.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.barSeat.create({
      data: { tenantId, propertyId, areaId: input.areaId, name: input.name, displayOrder: input.displayOrder ?? 0 },
    });
  });
}

export async function updateSeat(
  tenantId: string,
  id: string,
  input: { name?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.barSeat.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.barSeat.update({ where: { id }, data: input });
  });
}

export async function deleteSeat(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.barSeat.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.barSeat.delete({ where: { id } });
  });
}

// --- Dashboard ---
// Deliberately no tab/revenue metrics — no POS exists yet this phase
// (matches every prior unit's getDashboardStats).
export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [areaCount, tableCount, seatCount, drinkCategoryCount, drinkCount, activeDrinkCount] = await Promise.all([
      tx.barArea.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.barTable.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.barSeat.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.barDrinkCategory.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.barDrink.count({ where: { tenantId, propertyId } }),
      tx.barDrink.count({ where: { tenantId, propertyId, isActive: true } }),
    ]);

    return { areaCount, tableCount, seatCount, drinkCategoryCount, drinkCount, activeDrinkCount };
  });
}
