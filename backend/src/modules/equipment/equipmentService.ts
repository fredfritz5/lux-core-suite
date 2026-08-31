import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// Phase 5 (inventory: stock counts, transfers, equipment, 2026-08-31) —
// see the schema comment on Equipment for why this is a separate,
// deliberately simple register rather than folded into InventoryItem.

export function listEquipment(tenantId: string, filters: { propertyId?: string; businessUnitId?: string } = {}) {
  return withTenant(tenantId, (tx) =>
    tx.equipment.findMany({
      where: { propertyId: filters.propertyId, businessUnitId: filters.businessUnitId },
      orderBy: { name: "asc" },
    }),
  );
}

export function createEquipment(
  tenantId: string,
  input: {
    propertyId: string;
    businessUnitId?: string;
    name: string;
    category?: string;
    serialNumber?: string;
    purchaseDate?: Date;
    purchaseCost?: number;
    notes?: string;
  },
) {
  return withTenant(tenantId, (tx) => tx.equipment.create({ data: { tenantId, ...input } }));
}

export async function updateEquipment(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    category?: string;
    serialNumber?: string;
    purchaseDate?: Date;
    purchaseCost?: number;
    status?: "OPERATIONAL" | "UNDER_MAINTENANCE" | "OUT_OF_SERVICE" | "RETIRED";
    notes?: string;
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.equipment.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.equipment.update({ where: { id }, data: input });
  });
}

export async function deleteEquipment(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.equipment.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.equipment.delete({ where: { id } });
  });
}
