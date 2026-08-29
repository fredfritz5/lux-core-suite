import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";

export async function listDrivers(tenantId: string, propertyId?: string) {
  const drivers = await withTenant(tenantId, (tx) =>
    tx.driver.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { staff: { select: { id: true, fullName: true } } },
    }),
  );

  const imageByDriverId = await listMediaAssetsForLinkedIds(
    tenantId,
    "DRIVER",
    drivers.map((d) => d.id),
  );

  return drivers.map((d) => ({ ...d, imageUrl: imageByDriverId.get(d.id) ?? null }));
}

export function createDriver(
  tenantId: string,
  propertyId: string,
  input: { name: string; phone?: string; licenseNumber?: string; licenseExpiry?: string; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.driver.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        phone: input.phone,
        licenseNumber: input.licenseNumber,
        licenseExpiry: input.licenseExpiry ? new Date(input.licenseExpiry) : undefined,
        displayOrder: input.displayOrder ?? 0,
      },
    }),
  );
}

export async function updateDriver(
  tenantId: string,
  id: string,
  input: { name?: string; phone?: string; licenseNumber?: string; licenseExpiry?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.driver.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.driver.update({
      where: { id },
      data: {
        name: input.name,
        phone: input.phone,
        licenseNumber: input.licenseNumber,
        licenseExpiry: input.licenseExpiry ? new Date(input.licenseExpiry) : undefined,
        displayOrder: input.displayOrder,
        isActive: input.isActive,
      },
    });
  });
}

export async function deleteDriver(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.driver.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.driver.delete({ where: { id } });
  });
}

export class StaffPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`That staff member is not assigned to property ${propertyId}`);
  }
}

// EPIC 1 gap-closure — same Staff-vs-User separation pattern as
// spaTherapistService.linkTherapistToStaff/gymTrainerService.linkTrainerToStaff.
export async function linkDriverToStaff(tenantId: string, driverId: string, staffId: string | null, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const driver = await tx.driver.findUniqueOrThrow({ where: { id: driverId }, select: { propertyId: true } });
    assertPropertyContextMatch(driver.propertyId, contextPropertyId);

    if (staffId) {
      const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { primaryPropertyId: true } });
      if (staff.primaryPropertyId && staff.primaryPropertyId !== driver.propertyId) {
        throw new StaffPropertyMismatchError(driver.propertyId);
      }
    }

    return tx.driver.update({ where: { id: driverId }, data: { staffId } });
  });
}
