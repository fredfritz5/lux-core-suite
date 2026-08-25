import { withTenant } from "../../shared/db/tenantContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export async function listTrainers(tenantId: string, propertyId?: string) {
  const trainers = await withTenant(tenantId, (tx) =>
    tx.gymTrainer.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
  );

  const imageByTrainerId = await listMediaAssetsForLinkedIds(
    tenantId,
    "GYM_TRAINER",
    trainers.map((t) => t.id),
  );

  return trainers.map((t) => ({ ...t, imageUrl: imageByTrainerId.get(t.id) ?? null }));
}

export function createTrainer(
  tenantId: string,
  propertyId: string,
  input: { name: string; bio?: string; specialties?: string[]; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.gymTrainer.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        bio: input.bio,
        specialties: input.specialties ?? [],
        displayOrder: input.displayOrder ?? 0,
      },
    }),
  );
}

export async function updateTrainer(
  tenantId: string,
  id: string,
  input: { name?: string; bio?: string; specialties?: string[]; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymTrainer.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymTrainer.update({ where: { id }, data: input });
  });
}

export async function deleteTrainer(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymTrainer.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymTrainer.delete({ where: { id } });
  });
}
