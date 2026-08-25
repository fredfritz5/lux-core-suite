import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

export function listEquipment(tenantId: string, fitnessAreaId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.gymEquipment.findMany({
      where: { tenantId, fitnessAreaId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { fitnessArea: { select: { id: true, name: true } } },
    }),
  );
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
