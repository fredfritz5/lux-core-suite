import { withTenant } from "../../shared/db/tenantContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export interface WeeklyAvailabilityDay {
  dayOfWeek: number; // 0=Sunday..6=Saturday
  startTime: string; // "HH:mm"
  endTime: string; // "HH:mm"
}

export async function listTherapists(tenantId: string, propertyId?: string) {
  const therapists = await withTenant(tenantId, (tx) =>
    tx.spaTherapist.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { availability: { orderBy: { dayOfWeek: "asc" } }, staff: { select: { id: true, fullName: true } } },
    }),
  );

  const imageByTherapistId = await listMediaAssetsForLinkedIds(
    tenantId,
    "SPA_THERAPIST",
    therapists.map((t) => t.id),
  );

  return therapists.map((t) => ({ ...t, imageUrl: imageByTherapistId.get(t.id) ?? null }));
}

export function createTherapist(
  tenantId: string,
  propertyId: string,
  input: { name: string; bio?: string; specialties?: string[]; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.spaTherapist.create({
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

export async function updateTherapist(
  tenantId: string,
  id: string,
  input: { name?: string; bio?: string; specialties?: string[]; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.spaTherapist.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.spaTherapist.update({ where: { id }, data: input });
  });
}

export class StaffPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`That staff member is not assigned to property ${propertyId}`);
  }
}

// EPIC 1 gap-closure — the schema already carries SpaTherapist.staffId
// (added so a therapist profile can optionally point at a real Staff
// record, per the Staff-vs-User separation principle: a therapist doesn't
// need a login to be scheduled, but linking to Staff is what lets their
// shifts/attendance/leave be tracked as workforce data). This is the
// service function that actually sets it — same validation pattern as
// updateTherapist (property-scoped), plus a mismatch guard for staffId
// itself. A staff member with no primaryPropertyId is tenant-wide (can
// float across properties/BUs, per the "one employee, many BUs" mandate)
// so is never rejected on that basis.
export async function linkTherapistToStaff(
  tenantId: string,
  therapistId: string,
  staffId: string | null,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const therapist = await tx.spaTherapist.findUniqueOrThrow({ where: { id: therapistId }, select: { propertyId: true } });
    assertPropertyContextMatch(therapist.propertyId, contextPropertyId);

    if (staffId) {
      const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { primaryPropertyId: true } });
      if (staff.primaryPropertyId && staff.primaryPropertyId !== therapist.propertyId) {
        throw new StaffPropertyMismatchError(therapist.propertyId);
      }
    }

    return tx.spaTherapist.update({ where: { id: therapistId }, data: { staffId } });
  });
}

// Deletes the therapist's own availability rows first, in the same
// transaction — availability is owned data with no independent existence,
// so this is an application-level cascade (contrast deleteTreatmentCategory,
// which blocks deletion for genuinely independent children).
export async function deleteTherapist(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.spaTherapist.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    await tx.spaTherapistAvailability.deleteMany({ where: { therapistId: id } });
    await tx.spaTherapist.delete({ where: { id } });
  });
}

// Replaces the therapist's entire week in one call — a week is naturally
// edited as a whole, not row by row (matches setTableStatus's precedent of
// a narrow, single-purpose function rather than folding into general
// update).
export function setTherapistAvailability(
  tenantId: string,
  therapistId: string,
  days: WeeklyAvailabilityDay[],
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const therapist = await tx.spaTherapist.findUniqueOrThrow({ where: { id: therapistId }, select: { propertyId: true } });
    assertPropertyContextMatch(therapist.propertyId, contextPropertyId);
    await tx.spaTherapistAvailability.deleteMany({ where: { therapistId } });
    if (days.length > 0) {
      await tx.spaTherapistAvailability.createMany({
        data: days.map((d) => ({
          tenantId,
          propertyId: therapist.propertyId,
          therapistId,
          dayOfWeek: d.dayOfWeek,
          startTime: d.startTime,
          endTime: d.endTime,
        })),
      });
    }
    return tx.spaTherapistAvailability.findMany({ where: { therapistId }, orderBy: { dayOfWeek: "asc" } });
  });
}
