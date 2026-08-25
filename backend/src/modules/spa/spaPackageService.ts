import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

export function listPackages(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.spaPackage.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { items: { include: { treatment: { select: { id: true, name: true, price: true, durationMinutes: true } } } } },
    }),
  );
}

export function createPackage(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; price: number; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.spaPackage.create({
      data: { tenantId, propertyId, name: input.name, description: input.description, price: input.price, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updatePackage(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; price?: number; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.spaPackage.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.spaPackage.update({ where: { id }, data: input });
  });
}

// Package items cascade away with it (no independent meaning outside their
// package) — same application-level-cascade reasoning as deleteTherapist's
// availability rows, not a DB-level cascade.
export async function deletePackage(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.spaPackage.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    await tx.spaPackageItem.deleteMany({ where: { packageId: id } });
    await tx.spaPackage.delete({ where: { id } });
  });
}

// --- Package Items ---

export function addPackageItem(
  tenantId: string,
  packageId: string,
  input: { treatmentId: string; quantity?: number },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const pkg = await tx.spaPackage.findUniqueOrThrow({ where: { id: packageId }, select: { propertyId: true } });
    assertPropertyContextMatch(pkg.propertyId, contextPropertyId);
    const treatment = await tx.spaTreatment.findUniqueOrThrow({ where: { id: input.treatmentId }, select: { propertyId: true } });
    if (treatment.propertyId !== pkg.propertyId) throw new ParentPropertyMismatchError();
    return tx.spaPackageItem.create({
      data: { tenantId, propertyId: pkg.propertyId, packageId, treatmentId: input.treatmentId, quantity: input.quantity ?? 1 },
    });
  });
}

export function removePackageItem(tenantId: string, packageId: string, itemId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const pkg = await tx.spaPackage.findUniqueOrThrow({ where: { id: packageId }, select: { propertyId: true } });
    assertPropertyContextMatch(pkg.propertyId, contextPropertyId);
    return tx.spaPackageItem.deleteMany({ where: { id: itemId, packageId } });
  });
}
