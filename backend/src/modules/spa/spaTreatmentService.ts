import { withTenant } from "../../shared/db/tenantContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

// --- Treatment Categories ---

export function listTreatmentCategories(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.spaTreatmentCategory.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { treatments: true } } },
    }),
  );
}

export function createTreatmentCategory(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.spaTreatmentCategory.create({
      data: { tenantId, propertyId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateTreatmentCategory(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.spaTreatmentCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.spaTreatmentCategory.update({ where: { id }, data: input });
  });
}

export class TreatmentCategoryHasTreatmentsError extends Error {}

export async function deleteTreatmentCategory(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.spaTreatmentCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const treatmentCount = await tx.spaTreatment.count({ where: { categoryId: id } });
    if (treatmentCount > 0) throw new TreatmentCategoryHasTreatmentsError(id);
    await tx.spaTreatmentCategory.delete({ where: { id } });
  });
}

// --- Treatments ---

export async function listTreatments(tenantId: string, categoryId?: string, propertyId?: string) {
  const treatments = await withTenant(tenantId, (tx) =>
    tx.spaTreatment.findMany({
      where: { tenantId, categoryId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { category: { select: { id: true, name: true } } },
    }),
  );

  const imageByTreatmentId = await listMediaAssetsForLinkedIds(
    tenantId,
    "SPA_TREATMENT",
    treatments.map((t) => t.id),
  );

  return treatments.map((t) => ({ ...t, imageUrl: imageByTreatmentId.get(t.id) ?? null }));
}

export function createTreatment(
  tenantId: string,
  propertyId: string,
  input: { categoryId: string; name: string; description?: string; durationMinutes: number; price: number; displayOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const category = await tx.spaTreatmentCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
    if (category.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.spaTreatment.create({
      data: {
        tenantId,
        propertyId,
        categoryId: input.categoryId,
        name: input.name,
        description: input.description,
        durationMinutes: input.durationMinutes,
        price: input.price,
        displayOrder: input.displayOrder ?? 0,
      },
    });
  });
}

export async function updateTreatment(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    durationMinutes?: number;
    price?: number;
    categoryId?: string;
    displayOrder?: number;
    isActive?: boolean;
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.spaTreatment.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.spaTreatment.update({ where: { id }, data: input });
  });
}

// A treatment used inside a package is FK-RESTRICTed at the DB anyway;
// this guard turns that into the same friendly 409 pattern as
// DiningAreaHasTablesError/MenuCategoryHasItemsError instead of a raw
// Prisma FK-violation error surfacing to the client.
export class TreatmentInPackageError extends Error {}

export async function deleteTreatment(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.spaTreatment.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const packageItemCount = await tx.spaPackageItem.count({ where: { treatmentId: id } });
    if (packageItemCount > 0) throw new TreatmentInPackageError(id);
    await tx.spaTreatment.delete({ where: { id } });
  });
}
