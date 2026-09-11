import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

export function listEquipment(tenantId: string, fitnessAreaId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.gymEquipment.findMany({
      where: { tenantId, fitnessAreaId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { fitnessArea: { select: { id: true, name: true } }, equipment: true },
    }),
  );
}

// Phase D-inventory — links one floor-plan GymEquipment row into the
// tenant-wide Equipment asset register (warranty/maintenance
// scheduling), auto-creating the Equipment row the first time this is
// called for a given GymEquipment (idempotent — calling it again on an
// already-linked row just returns the existing link, same reasoning
// SupplierItem's upsert already follows).
export async function linkToEquipmentRegister(tenantId: string, gymEquipmentId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const gymEquipment = await tx.gymEquipment.findUniqueOrThrow({ where: { id: gymEquipmentId } });
    assertPropertyContextMatch(gymEquipment.propertyId, contextPropertyId);
    if (gymEquipment.equipmentId) {
      return tx.gymEquipment.findUniqueOrThrow({ where: { id: gymEquipmentId }, include: { equipment: true } });
    }
    const equipment = await tx.equipment.create({
      data: { tenantId, propertyId: gymEquipment.propertyId, businessUnitId: "gym", name: gymEquipment.name },
    });
    return tx.gymEquipment.update({
      where: { id: gymEquipmentId },
      data: { equipmentId: equipment.id },
      include: { equipment: true },
    });
  });
}

// Bulk version of the above — every GymEquipment row at a property
// without a link yet gets its own new Equipment row created and
// linked. The one-time backfill Phase 0's migration itself couldn't do
// (Equipment/the equipmentId column didn't exist before it), exposed
// as a real idempotent action rather than a throwaway script.
export async function backfillGymEquipmentLinks(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const unlinked = await tx.gymEquipment.findMany({ where: { propertyId, equipmentId: null } });
    const linked: string[] = [];
    for (const ge of unlinked) {
      const equipment = await tx.equipment.create({
        data: { tenantId, propertyId: ge.propertyId, businessUnitId: "gym", name: ge.name },
      });
      await tx.gymEquipment.update({ where: { id: ge.id }, data: { equipmentId: equipment.id } });
      linked.push(ge.id);
    }
    return linked;
  });
}

export function createEquipment(
  tenantId: string,
  propertyId: string,
  input: { fitnessAreaId?: string; name: string; description?: string; quantity?: number; displayOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    if (input.fitnessAreaId) {
      const area = await tx.gymFitnessArea.findUniqueOrThrow({ where: { id: input.fitnessAreaId }, select: { propertyId: true } });
      if (area.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    }
    return tx.gymEquipment.create({
      data: {
        tenantId,
        propertyId,
        fitnessAreaId: input.fitnessAreaId,
        name: input.name,
        description: input.description,
        quantity: input.quantity ?? 1,
        displayOrder: input.displayOrder ?? 0,
      },
    });
  });
}

export async function updateEquipment(
  tenantId: string,
  id: string,
  input: { fitnessAreaId?: string | null; name?: string; description?: string; quantity?: number; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymEquipment.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymEquipment.update({ where: { id }, data: input });
  });
}

export async function deleteEquipment(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymEquipment.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymEquipment.delete({ where: { id } });
  });
}
