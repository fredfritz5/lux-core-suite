import type { RestaurantAreaLocation, RestaurantAreaView, RestaurantDiningAreaAmenity, RestaurantTableStatus } from "@prisma/client";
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
      include: { _count: { select: { tables: true } }, assignedStaff: { select: { id: true, fullName: true } } },
    }),
  );
}

export function createDiningArea(
  tenantId: string,
  propertyId: string,
  input: {
    name: string;
    description?: string;
    displayOrder?: number;
    location?: RestaurantAreaLocation;
    view?: RestaurantAreaView;
    amenities?: RestaurantDiningAreaAmenity[];
  },
) {
  return withTenant(tenantId, (tx) =>
    tx.restaurantDiningArea.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        description: input.description,
        displayOrder: input.displayOrder ?? 0,
        location: input.location,
        view: input.view,
        amenities: input.amenities,
      },
    }),
  );
}

export async function updateDiningArea(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    displayOrder?: number;
    isActive?: boolean;
    location?: RestaurantAreaLocation;
    view?: RestaurantAreaView;
    amenities?: RestaurantDiningAreaAmenity[];
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.restaurantDiningArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.restaurantDiningArea.update({ where: { id }, data: input });
  });
}

export class StationStaffPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`That staff member is not assigned to property ${propertyId}`);
  }
}

// Phase 2 (staff-linking pattern extension, 2026-08-31) — the brief's "a
// waiter should be assignable to a section." Same shape as
// kitchenStationService.assignKitchenStationStaff.
export async function assignDiningAreaStaff(tenantId: string, id: string, staffId: string | null, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const area = await tx.restaurantDiningArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(area.propertyId, contextPropertyId);

    if (staffId) {
      const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { primaryPropertyId: true } });
      if (staff.primaryPropertyId && staff.primaryPropertyId !== area.propertyId) {
        throw new StationStaffPropertyMismatchError(area.propertyId);
      }
    }

    return tx.restaurantDiningArea.update({ where: { id }, data: { assignedStaffId: staffId } });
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
// Phase D2 (Restaurant/Kitchen unification) — menu counts now come from
// the shared MenuCategory/MenuItem tables (see restaurantMenuService.ts's
// header comment).
//
// Restaurant Business Unit Program, Phase 14 — the config-state counts
// above (dining areas/tables/menu) answer "is this restaurant set up,"
// not "what actually happened today," which is the whole point of an
// operational dashboard (Phase 0 audit's own "DO NOT consider the task
// complete because TypeScript passes... success requires the complete
// operational flow to work" standard). Everything from revenueToday
// down is computed fresh on every load — nothing here is stored
// redundantly — from the same KitchenOrder/Payment/InventoryItem/
// RestaurantTableReservation data every other Restaurant screen already
// reads and writes.
function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const today = startOfToday();

    const [
      diningAreaCount,
      tables,
      categoryCount,
      itemCount,
      availableItemCount,
      revenueAgg,
      ordersToday,
      reservationsTodayCount,
      foodBeverageInventoryItems,
      topItemLines,
      staffWorkingCount,
    ] = await Promise.all([
      tx.restaurantDiningArea.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.restaurantTable.findMany({ where: { tenantId, propertyId, isActive: true }, select: { status: true } }),
      tx.menuCategory.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.menuItem.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.menuItem.count({ where: { tenantId, propertyId, isActive: true, available: true } }),
      tx.payment.aggregate({
        where: { tenantId, propertyId, businessUnitId: "restaurant", status: "COMPLETED", createdAt: { gte: today } },
        _sum: { amount: true },
        _count: true,
      }),
      tx.kitchenOrder.findMany({ where: { tenantId, propertyId, createdAt: { gte: today } }, select: { status: true } }),
      tx.restaurantTableReservation.count({
        where: { tenantId, propertyId, startsAt: { gte: today }, status: { in: ["CONFIRMED", "SEATED"] } },
      }),
      tx.inventoryItem.findMany({
        where: { tenantId, propertyId, category: "FOOD_BEVERAGE" },
        select: { currentQuantity: true, parLevel: true },
      }),
      tx.kitchenOrderItem.findMany({
        where: { tenantId, kitchenOrder: { tenantId, propertyId, createdAt: { gte: today }, status: { notIn: ["CANCELLED", "VOIDED"] } } },
        select: { quantity: true, menuItem: { select: { name: true } }, comboName: true },
      }),
      // EPIC 1 gap-closure — clocked in (actualClockIn set) and not yet
      // clocked out today, same "currently working" signal
      // staffShiftService's own clockIn/clockOut already establish.
      tx.staffShift.count({
        where: { tenantId, propertyId, date: today, actualClockIn: { not: null }, actualClockOut: null, staff: { primaryBusinessUnitId: "restaurant" } },
      }),
    ]);

    const tableStatusCounts: Record<RestaurantTableStatus, number> = {
      AVAILABLE: 0,
      OCCUPIED: 0,
      RESERVED: 0,
      CLEANING: 0,
      OUT_OF_SERVICE: 0,
    };
    for (const t of tables) tableStatusCounts[t.status]++;

    const orderStatusCountsToday: Record<string, number> = {
      PENDING: 0,
      PREPARING: 0,
      READY: 0,
      DELIVERED: 0,
      PAID: 0,
      VOIDED: 0,
      CANCELLED: 0,
    };
    for (const o of ordersToday) orderStatusCountsToday[o.status] = (orderStatusCountsToday[o.status] ?? 0) + 1;

    // Top sellers by quantity — a combo line has no menuItem relation
    // (see KitchenOrderItem's own schema comment on why combo lines are
    // excluded from every other per-item Restaurant metric too, e.g.
    // station routing and recipe consumption), so it's named from its
    // own snapshot comboName instead.
    const quantityByName = new Map<string, number>();
    for (const line of topItemLines) {
      const name = line.menuItem?.name ?? line.comboName;
      if (!name) continue;
      quantityByName.set(name, (quantityByName.get(name) ?? 0) + line.quantity);
    }
    const topItemsToday = [...quantityByName.entries()]
      .map(([name, quantity]) => ({ name, quantity }))
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);

    const revenueToday = Number(revenueAgg._sum.amount ?? 0);
    const paidOrCompletedPaymentsToday = revenueAgg._count;
    const lowStockIngredientCount = foodBeverageInventoryItems.filter((i) => Number(i.currentQuantity) <= Number(i.parLevel)).length;

    return {
      diningAreaCount,
      tableCount: tables.length,
      tableStatusCounts,
      menuCategoryCount: categoryCount,
      menuItemCount: itemCount,
      menuItemAvailableCount: availableItemCount,
      revenueToday,
      averageOrderValueToday: paidOrCompletedPaymentsToday > 0 ? Math.round((revenueToday / paidOrCompletedPaymentsToday) * 100) / 100 : 0,
      ordersTodayCount: ordersToday.length,
      orderStatusCountsToday,
      reservationsTodayCount,
      lowStockIngredientCount,
      topItemsToday,
      staffWorkingCount,
    };
  });
}
