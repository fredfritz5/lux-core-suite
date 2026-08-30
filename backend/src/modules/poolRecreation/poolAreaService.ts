import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";
import type { PoolAreaAmenity, PoolAreaType } from "@prisma/client";

// --- Pool Areas ---

export async function listAreas(tenantId: string, propertyId?: string) {
  const areas = await withTenant(tenantId, (tx) =>
    tx.poolArea.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { activities: true, cabanas: true, loungers: true, equipment: true } } },
    }),
  );

  const imageByAreaId = await listMediaAssetsForLinkedIds(
    tenantId,
    "POOL_AREA",
    areas.map((a) => a.id),
  );

  return areas.map((a) => ({ ...a, imageUrl: imageByAreaId.get(a.id) ?? null }));
}

export function createArea(
  tenantId: string,
  propertyId: string,
  input: {
    name: string;
    description?: string;
    capacity?: number;
    displayOrder?: number;
    poolType?: PoolAreaType;
    amenities?: PoolAreaAmenity[];
  },
) {
  return withTenant(tenantId, (tx) =>
    tx.poolArea.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        description: input.description,
        capacity: input.capacity ?? 1,
        displayOrder: input.displayOrder ?? 0,
        poolType: input.poolType,
        amenities: input.amenities,
      },
    }),
  );
}

export async function updateArea(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    capacity?: number;
    displayOrder?: number;
    isActive?: boolean;
    poolType?: PoolAreaType;
    amenities?: PoolAreaAmenity[];
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.poolArea.update({ where: { id }, data: input });
  });
}

// A pool area is genuinely in use once it has any activity, cabana,
// lounger, or equipment referencing it — four independently meaningful
// children (extends Bar's two-child AreaHasSeatingError pattern and
// Gym's single-child FitnessAreaHasEquipmentError pattern to all four a
// pool area can have), so a raw Postgres FK-RESTRICT error never
// surfaces as an ugly 500.
export class PoolAreaHasContentError extends Error {}

export async function deleteArea(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.poolArea.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const [activityCount, cabanaCount, loungerCount, equipmentCount] = await Promise.all([
      tx.poolActivity.count({ where: { poolId: id } }),
      tx.poolCabana.count({ where: { poolId: id } }),
      tx.poolLounger.count({ where: { poolId: id } }),
      tx.poolEquipmentItem.count({ where: { poolId: id } }),
    ]);
    if (activityCount + cabanaCount + loungerCount + equipmentCount > 0) throw new PoolAreaHasContentError(id);
    await tx.poolArea.delete({ where: { id } });
  });
}

// --- Dashboard ---
// Deliberately no booking/utilization metrics — no booking engine exists
// yet this phase (matches every prior unit's getDashboardStats).
export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [
      poolCount,
      activityCategoryCount,
      totalActivities,
      activeActivities,
      instructorCount,
      cabanaCount,
      loungerCount,
      equipmentCount,
    ] = await Promise.all([
      tx.poolArea.count({ where: { tenantId, propertyId } }),
      tx.poolActivityCategory.count({ where: { tenantId, propertyId } }),
      tx.poolActivity.count({ where: { tenantId, propertyId } }),
      tx.poolActivity.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.poolInstructor.count({ where: { tenantId, propertyId } }),
      tx.poolCabana.count({ where: { tenantId, propertyId } }),
      tx.poolLounger.count({ where: { tenantId, propertyId } }),
      tx.poolEquipmentItem.count({ where: { tenantId, propertyId } }),
    ]);

    return {
      poolCount,
      activityCategoryCount,
      totalActivities,
      activeActivities,
      instructorCount,
      cabanaCount,
      loungerCount,
      equipmentCount,
    };
  });
}
