import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

// --- Areas ---

export function listAreas(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.barArea.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { tables: true, seats: true } }, assignedStaff: { select: { id: true, fullName: true } } },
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

export class StationStaffPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`That staff member is not assigned to property ${propertyId}`);
  }
}

// Phase 2 (staff-linking pattern extension, 2026-08-31) — same shape as
// kitchenStationService.assignKitchenStationStaff/restaurantService
// .assignDiningAreaStaff.
export async function assignAreaStaff(tenantId: string, id: string, staffId: string | null, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const area = await tx.barArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(area.propertyId, contextPropertyId);

    if (staffId) {
      const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { primaryPropertyId: true } });
      if (staff.primaryPropertyId && staff.primaryPropertyId !== area.propertyId) {
        throw new StationStaffPropertyMismatchError(area.propertyId);
      }
    }

    return tx.barArea.update({ where: { id }, data: { assignedStaffId: staffId } });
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
// Bar & Lounge operational-completeness pass — the config-state counts
// below answer "is this bar set up," not "what actually happened today,"
// the same gap Restaurant's own dashboard closed first (see
// restaurantService.ts's getDashboardStats for the identical reasoning
// and the exact same computation shape, copied here for Bar).
function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const today = startOfToday();

    const [
      areaCount,
      tableCount,
      seatCount,
      drinkCategoryCount,
      drinkCount,
      activeDrinkCount,
      revenueAgg,
      ordersToday,
      topDrinkLines,
    ] = await Promise.all([
      tx.barArea.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.barTable.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.barSeat.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.barDrinkCategory.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.barDrink.count({ where: { tenantId, propertyId } }),
      tx.barDrink.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.payment.aggregate({
        where: { tenantId, propertyId, businessUnitId: "bar", status: "COMPLETED", createdAt: { gte: today } },
        _sum: { amount: true },
        _count: true,
      }),
      tx.barOrder.findMany({ where: { tenantId, propertyId, createdAt: { gte: today } }, select: { status: true } }),
      tx.barOrderItem.findMany({
        where: { tenantId, barOrder: { tenantId, propertyId, createdAt: { gte: today }, status: { notIn: ["CANCELLED", "VOIDED"] } } },
        select: { quantity: true, drink: { select: { name: true } }, comboName: true },
      }),
    ]);

    const orderStatusCountsToday: Record<string, number> = { OPEN: 0, PREPARING: 0, SERVED: 0, PAID: 0, VOIDED: 0, CANCELLED: 0 };
    for (const o of ordersToday) orderStatusCountsToday[o.status] = (orderStatusCountsToday[o.status] ?? 0) + 1;

    // EPIC 1 gap-closure — a combo line has no drink relation (see
    // BarOrderItem's own schema comment), named from its own snapshot
    // comboName instead, same convention as Restaurant's topItemsToday.
    const quantityByName = new Map<string, number>();
    for (const line of topDrinkLines) {
      const name = line.drink?.name ?? line.comboName;
      if (!name) continue;
      quantityByName.set(name, (quantityByName.get(name) ?? 0) + line.quantity);
    }
    const topDrinksToday = [...quantityByName.entries()]
      .map(([name, quantity]) => ({ name, quantity }))
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);

    const revenueToday = Number(revenueAgg._sum.amount ?? 0);
    const paidPaymentsToday = revenueAgg._count;

    return {
      areaCount,
      tableCount,
      seatCount,
      drinkCategoryCount,
      drinkCount,
      activeDrinkCount,
      revenueToday,
      averageOrderValueToday: paidPaymentsToday > 0 ? Math.round((revenueToday / paidPaymentsToday) * 100) / 100 : 0,
      ordersTodayCount: ordersToday.length,
      orderStatusCountsToday,
      topDrinksToday,
    };
  });
}
