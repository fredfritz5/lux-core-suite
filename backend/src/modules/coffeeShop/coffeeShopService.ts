import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// --- Counters ---

export function listCounters(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.coffeeShopCounter.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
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
// Deliberately no throughput/revenue metrics — no POS exists yet this
// phase (matches every prior unit's getDashboardStats).
export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [counterCount, seatingAreaCount, menuCategoryCount, itemCount, activeItemCount, modifierGroupCount] = await Promise.all([
      tx.coffeeShopCounter.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.coffeeShopSeatingArea.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.coffeeShopMenuCategory.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.coffeeShopMenuItem.count({ where: { tenantId, propertyId } }),
      tx.coffeeShopMenuItem.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.coffeeShopModifierGroup.count({ where: { tenantId, propertyId, isActive: true } }),
    ]);

    return { counterCount, seatingAreaCount, menuCategoryCount, itemCount, activeItemCount, modifierGroupCount };
  });
}
