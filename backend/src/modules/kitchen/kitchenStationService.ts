import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// Restaurant Business Unit Program, Phase 5 (kitchen station routing) —
// Owner-configurable stations (Hot Kitchen/Cold Kitchen/Grill/Pastry/
// Bakery/Drinks/Dessert are examples, not fixed values), the same
// reasoning MenuCategory already established for categories.

export function listKitchenStations(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.kitchenStation.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
  );
}

export function createKitchenStation(tenantId: string, propertyId: string, input: { name: string; displayOrder?: number }) {
  return withTenant(tenantId, (tx) =>
    tx.kitchenStation.create({
      data: { tenantId, propertyId, name: input.name, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateKitchenStation(
  tenantId: string,
  id: string,
  input: Partial<{ name: string; isActive: boolean; displayOrder: number }>,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.kitchenStation.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.kitchenStation.update({ where: { id }, data: input });
  });
}

export async function deleteKitchenStation(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.kitchenStation.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    // Unassign rather than block deletion — a MenuItem pointing at a
    // deleted station just goes back to "no station assigned", same
    // relaxed-on-delete stance ON DELETE SET NULL already gives the FK.
    await tx.menuItem.updateMany({ where: { stationId: id }, data: { stationId: null } });
    return tx.kitchenStation.delete({ where: { id } });
  });
}
