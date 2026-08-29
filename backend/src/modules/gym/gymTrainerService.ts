import { withTenant } from "../../shared/db/tenantContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export async function listTrainers(tenantId: string, propertyId?: string) {
  const trainers = await withTenant(tenantId, (tx) =>
    tx.gymTrainer.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { staff: { select: { id: true, fullName: true } } },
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

export class StaffPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`That staff member is not assigned to property ${propertyId}`);
  }
}

// EPIC 1 gap-closure — same Staff-vs-User separation pattern as
// spaTherapistService.linkTherapistToStaff: a trainer doesn't need a
// login to be scheduled, but linking to Staff is what lets their
// shifts/attendance/leave be tracked as real workforce data. A staff
// member with no primaryPropertyId is tenant-wide (can float across
// properties/BUs) so is never rejected on that basis.
export async function linkTrainerToStaff(
  tenantId: string,
  trainerId: string,
  staffId: string | null,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const trainer = await tx.gymTrainer.findUniqueOrThrow({ where: { id: trainerId }, select: { propertyId: true } });
    assertPropertyContextMatch(trainer.propertyId, contextPropertyId);

    if (staffId) {
      const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { primaryPropertyId: true } });
      if (staff.primaryPropertyId && staff.primaryPropertyId !== trainer.propertyId) {
        throw new StaffPropertyMismatchError(trainer.propertyId);
      }
    }

    return tx.gymTrainer.update({ where: { id: trainerId }, data: { staffId } });
  });
}
