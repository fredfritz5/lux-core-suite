import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

// --- Service Categories ---

export function listServiceCategories(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.transferServiceCategory.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { services: true } } },
    }),
  );
}

export function createServiceCategory(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.transferServiceCategory.create({
      data: { tenantId, propertyId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateServiceCategory(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.transferServiceCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.transferServiceCategory.update({ where: { id }, data: input });
  });
}

export class TransferServiceCategoryHasServicesError extends Error {}

export async function deleteServiceCategory(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.transferServiceCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const serviceCount = await tx.transferService.count({ where: { categoryId: id } });
    if (serviceCount > 0) throw new TransferServiceCategoryHasServicesError(id);
    await tx.transferServiceCategory.delete({ where: { id } });
  });
}

// --- Transfer Services ---

export function listServices(tenantId: string, categoryId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.transferService.findMany({
      where: { tenantId, categoryId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: {
        category: { select: { id: true, name: true } },
        pickupLocation: { select: { id: true, name: true } },
        dropoffLocation: { select: { id: true, name: true } },
      },
    }),
  );
}

export function createService(
  tenantId: string,
  propertyId: string,
  input: {
    categoryId: string;
    pickupLocationId?: string;
    dropoffLocationId?: string;
    name: string;
    description?: string;
    price: number;
    estimatedDurationMinutes?: number;
    capacity?: number;
    displayOrder?: number;
  },
) {
  return withTenant(tenantId, async (tx) => {
    const category = await tx.transferServiceCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
    if (category.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    if (input.pickupLocationId) {
      const pickup = await tx.transferLocation.findUniqueOrThrow({ where: { id: input.pickupLocationId }, select: { propertyId: true } });
      if (pickup.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    }
    if (input.dropoffLocationId) {
      const dropoff = await tx.transferLocation.findUniqueOrThrow({ where: { id: input.dropoffLocationId }, select: { propertyId: true } });
      if (dropoff.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    }
    return tx.transferService.create({
      data: {
        tenantId,
        propertyId,
        categoryId: input.categoryId,
        pickupLocationId: input.pickupLocationId,
        dropoffLocationId: input.dropoffLocationId,
        name: input.name,
        description: input.description,
        price: input.price,
        estimatedDurationMinutes: input.estimatedDurationMinutes,
        capacity: input.capacity,
        displayOrder: input.displayOrder ?? 0,
      },
    });
  });
}

export async function updateService(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    price?: number;
    estimatedDurationMinutes?: number;
    capacity?: number;
    categoryId?: string;
    pickupLocationId?: string | null;
    dropoffLocationId?: string | null;
    displayOrder?: number;
    isActive?: boolean;
    isAvailable?: boolean;
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.transferService.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    if (input.categoryId) {
      const category = await tx.transferServiceCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
      if (category.propertyId !== existing.propertyId) throw new ParentPropertyMismatchError();
    }
    if (input.pickupLocationId) {
      const pickup = await tx.transferLocation.findUniqueOrThrow({ where: { id: input.pickupLocationId }, select: { propertyId: true } });
      if (pickup.propertyId !== existing.propertyId) throw new ParentPropertyMismatchError();
    }
    if (input.dropoffLocationId) {
      const dropoff = await tx.transferLocation.findUniqueOrThrow({ where: { id: input.dropoffLocationId }, select: { propertyId: true } });
      if (dropoff.propertyId !== existing.propertyId) throw new ParentPropertyMismatchError();
    }
    return tx.transferService.update({ where: { id }, data: input });
  });
}

export async function deleteService(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.transferService.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.transferService.delete({ where: { id } });
  });
}
