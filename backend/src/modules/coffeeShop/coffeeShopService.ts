import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// --- Counters ---

export function listCounters(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.coffeeShopCounter.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { assignedStaff: { select: { id: true, fullName: true } } },
    }),
  );
}

export function createCounter(tenantId: string, propertyId: string, input: { name: string; description?: string; displayOrder?: number }) {
  return withTenant(tenantId, (tx) =>
    tx.coffeeShopCounter.create({
      data: { tenantId, propertyId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateCounter(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.coffeeShopCounter.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.coffeeShopCounter.update({ where: { id }, data: input });
  });
}

export class StationStaffPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`That staff member is not assigned to property ${propertyId}`);
  }
}

// Phase 2 (staff-linking pattern extension, 2026-08-31) — same shape as
// kitchenStationService.assignKitchenStationStaff/barService.assignAreaStaff.
export async function assignCounterStaff(tenantId: string, id: string, staffId: string | null, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const counter = await tx.coffeeShopCounter.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(counter.propertyId, contextPropertyId);

    if (staffId) {
      const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { primaryPropertyId: true } });
      if (staff.primaryPropertyId && staff.primaryPropertyId !== counter.propertyId) {
        throw new StationStaffPropertyMismatchError(counter.propertyId);
      }
    }

    return tx.coffeeShopCounter.update({ where: { id }, data: { assignedStaffId: staffId } });
  });
}

export async function deleteCounter(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.coffeeShopCounter.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.coffeeShopCounter.delete({ where: { id } });
  });
}

// --- Seating Areas ---

export function listSeatingAreas(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.coffeeShopSeatingArea.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
  );
}

export function createSeatingArea(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; capacity?: number; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.coffeeShopSeatingArea.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        description: input.description,
        capacity: input.capacity ?? 1,
        displayOrder: input.displayOrder ?? 0,
      },
    }),
  );
}

export async function updateSeatingArea(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; capacity?: number; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.coffeeShopSeatingArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.coffeeShopSeatingArea.update({ where: { id }, data: input });
  });
}

export async function deleteSeatingArea(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.coffeeShopSeatingArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.coffeeShopSeatingArea.delete({ where: { id } });
  });
}

// --- Dashboard ---
// Coffee Shop/Cafeteria operational-completeness pass — the config-state
// counts below answer "is this counter set up," not "what actually
// happened today," the same gap Bar's own dashboard closed first (see
// barService.ts's getDashboardStats for the identical reasoning and the
// exact same computation shape, copied here for Coffee Shop).
function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const today = startOfToday();

    const [
      counterCount,
      seatingAreaCount,
      menuCategoryCount,
      itemCount,
      activeItemCount,
      modifierGroupCount,
      revenueAgg,
      ordersToday,
      topItemLines,
    ] = await Promise.all([
      tx.coffeeShopCounter.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.coffeeShopSeatingArea.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.coffeeShopMenuCategory.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.coffeeShopMenuItem.count({ where: { tenantId, propertyId } }),
      tx.coffeeShopMenuItem.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.coffeeShopModifierGroup.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.payment.aggregate({
        where: { tenantId, propertyId, businessUnitId: "coffee_shop", status: "COMPLETED", createdAt: { gte: today } },
        _sum: { amount: true },
        _count: true,
      }),
      tx.coffeeShopOrder.findMany({ where: { tenantId, propertyId, createdAt: { gte: today } }, select: { status: true } }),
      tx.coffeeShopOrderItem.findMany({
        where: { tenantId, order: { tenantId, propertyId, createdAt: { gte: today }, status: { notIn: ["CANCELLED", "VOIDED"] } } },
        select: { quantity: true, menuItem: { select: { name: true } }, comboName: true },
      }),
    ]);

    const orderStatusCountsToday: Record<string, number> = { OPEN: 0, PREPARING: 0, SERVED: 0, PAID: 0, VOIDED: 0, CANCELLED: 0 };
    for (const o of ordersToday) orderStatusCountsToday[o.status] = (orderStatusCountsToday[o.status] ?? 0) + 1;

    // EPIC 1 gap-closure — a combo line has no menuItem relation, named
    // from its own snapshot comboName instead, same convention as
    // Restaurant/Bar's topItemsToday.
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
    const paidPaymentsToday = revenueAgg._count;

    return {
      counterCount,
      seatingAreaCount,
      menuCategoryCount,
      itemCount,
      activeItemCount,
      modifierGroupCount,
      revenueToday,
      averageOrderValueToday: paidPaymentsToday > 0 ? Math.round((revenueToday / paidPaymentsToday) * 100) / 100 : 0,
      ordersTodayCount: ordersToday.length,
      orderStatusCountsToday,
      topItemsToday,
    };
  });
}
