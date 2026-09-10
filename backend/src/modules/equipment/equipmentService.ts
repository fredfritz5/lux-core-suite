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
    warrantyExpiresAt?: Date;
    maintenanceIntervalDays?: number;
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
    warrantyExpiresAt?: Date;
    maintenanceIntervalDays?: number;
    nextMaintenanceDueAt?: Date;
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.equipment.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.equipment.update({ where: { id }, data: input });
  });
}

// Phase D-inventory — the "I just serviced this" action: closes a real
// MaintenanceTask (COMPLETED, the same model every other reported/
// assigned maintenance job already uses, not a second parallel log),
// stamps lastMaintenanceAt, and rolls nextMaintenanceDueAt forward by
// the equipment's own maintenanceIntervalDays when one is set. Creates
// its own MaintenanceTask row (already REPORTED and COMPLETED in one
// step) rather than requiring a fault report to exist first, since a
// routine service visit often isn't preceded by one.
export async function logMaintenance(
  tenantId: string,
  id: string,
  input: { notes?: string; performedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const equipment = await tx.equipment.findUniqueOrThrow({ where: { id } });
    assertPropertyContextMatch(equipment.propertyId, contextPropertyId);

    const now = new Date();
    await tx.maintenanceTask.create({
      data: {
        tenantId,
        propertyId: equipment.propertyId,
        equipmentId: equipment.id,
        description: `Maintenance: ${equipment.name}${input.notes ? ` — ${input.notes}` : ""}`,
        status: "COMPLETED",
        reportedByStaffId: input.performedByStaffId,
        assignedToStaffId: input.performedByStaffId,
        resolutionNotes: input.notes,
        resolvedAt: now,
      },
    });

    const nextMaintenanceDueAt = equipment.maintenanceIntervalDays
      ? new Date(now.getTime() + equipment.maintenanceIntervalDays * 24 * 60 * 60 * 1000)
      : undefined;

    return tx.equipment.update({
      where: { id },
      data: { lastMaintenanceAt: now, status: "OPERATIONAL", ...(nextMaintenanceDueAt ? { nextMaintenanceDueAt } : {}) },
    });
  });
}

export async function deleteEquipment(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.equipment.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.equipment.delete({ where: { id } });
  });
}
