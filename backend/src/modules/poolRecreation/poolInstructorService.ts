import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";

export async function listInstructors(tenantId: string, propertyId?: string) {
  const instructors = await withTenant(tenantId, (tx) =>
    tx.poolInstructor.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { staff: { select: { id: true, fullName: true } } },
    }),
  );

  const imageByInstructorId = await listMediaAssetsForLinkedIds(
    tenantId,
    "POOL_INSTRUCTOR",
    instructors.map((i) => i.id),
  );

  return instructors.map((i) => ({ ...i, imageUrl: imageByInstructorId.get(i.id) ?? null }));
}

export function createInstructor(
  tenantId: string,
  propertyId: string,
  input: { name: string; bio?: string; specialties?: string[]; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.poolInstructor.create({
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

export async function updateInstructor(
  tenantId: string,
  id: string,
  input: { name?: string; bio?: string; specialties?: string[]; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolInstructor.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.poolInstructor.update({ where: { id }, data: input });
  });
}

export async function deleteInstructor(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolInstructor.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.poolInstructor.delete({ where: { id } });
  });
}

export class StaffPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`That staff member is not assigned to property ${propertyId}`);
  }
}

// EPIC1 Phase 6 gap-closure — same pattern as
// spaTherapistService.linkTherapistToStaff/gymTrainerService.linkTrainerToStaff/
// transportationDriverService.linkDriverToStaff: sets PoolInstructor.staffId,
// property-scoped, with a mismatch guard. A staff member with no
// primaryPropertyId is tenant-wide so is never rejected on that basis.
export async function linkInstructorToStaff(
  tenantId: string,
  instructorId: string,
  staffId: string | null,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const instructor = await tx.poolInstructor.findUniqueOrThrow({ where: { id: instructorId }, select: { propertyId: true } });
    assertPropertyContextMatch(instructor.propertyId, contextPropertyId);

    if (staffId) {
      const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { primaryPropertyId: true } });
      if (staff.primaryPropertyId && staff.primaryPropertyId !== instructor.propertyId) {
        throw new StaffPropertyMismatchError(instructor.propertyId);
      }
    }

    return tx.poolInstructor.update({ where: { id: instructorId }, data: { staffId } });
  });
}
