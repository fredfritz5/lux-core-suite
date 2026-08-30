import type { SpaRoomAmenity } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// --- Treatment Rooms ---

export function listTreatmentRooms(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.spaTreatmentRoom.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
  );
}

export function createTreatmentRoom(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; capacity?: number; displayOrder?: number; amenities?: SpaRoomAmenity[] },
) {
  return withTenant(tenantId, (tx) =>
    tx.spaTreatmentRoom.create({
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

export async function updateTreatmentRoom(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    capacity?: number;
    displayOrder?: number;
    isActive?: boolean;
    amenities?: SpaRoomAmenity[];
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.spaTreatmentRoom.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.spaTreatmentRoom.update({ where: { id }, data: input });
  });
}

// No referential-integrity guard needed — nothing this phase points a
// foreign key at SpaTreatmentRoom (contrast deleteDiningArea, which has
// Tables). Direct delete is correct as-is.
export async function deleteTreatmentRoom(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.spaTreatmentRoom.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.spaTreatmentRoom.delete({ where: { id } });
  });
}

// --- Dashboard ---
// Deliberately no revenue/booking metrics — no appointment/POS transaction
// data exists yet this phase (matches restaurantService.getDashboardStats).
export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [treatmentCategoryCount, treatmentCount, activeTreatmentCount, treatmentRoomCount, therapistCount, packageCount] =
      await Promise.all([
        tx.spaTreatmentCategory.count({ where: { tenantId, propertyId, isActive: true } }),
        tx.spaTreatment.count({ where: { tenantId, propertyId } }),
        tx.spaTreatment.count({ where: { tenantId, propertyId, isActive: true } }),
        tx.spaTreatmentRoom.count({ where: { tenantId, propertyId, isActive: true } }),
        tx.spaTherapist.count({ where: { tenantId, propertyId, isActive: true } }),
        tx.spaPackage.count({ where: { tenantId, propertyId, isActive: true } }),
      ]);

    return { treatmentCategoryCount, treatmentCount, activeTreatmentCount, treatmentRoomCount, therapistCount, packageCount };
  });
}
