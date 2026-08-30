import type { GymAreaAmenity } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export function listFitnessAreas(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.gymFitnessArea.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { equipment: true } } },
    }),
  );
}

export function createFitnessArea(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; capacity?: number; displayOrder?: number; amenities?: GymAreaAmenity[] },
) {
  return withTenant(tenantId, (tx) =>
    tx.gymFitnessArea.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        description: input.description,
        capacity: input.capacity ?? 1,
        displayOrder: input.displayOrder ?? 0,
        amenities: input.amenities,
      },
    }),
  );
}

export async function updateFitnessArea(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    capacity?: number;
    displayOrder?: number;
    isActive?: boolean;
    amenities?: GymAreaAmenity[];
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymFitnessArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymFitnessArea.update({ where: { id }, data: input });
  });
}

export class FitnessAreaHasEquipmentError extends Error {}

export async function deleteFitnessArea(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.gymFitnessArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const equipmentCount = await tx.gymEquipment.count({ where: { fitnessAreaId: id } });
    if (equipmentCount > 0) throw new FitnessAreaHasEquipmentError(id);
    await tx.gymFitnessArea.delete({ where: { id } });
  });
}
