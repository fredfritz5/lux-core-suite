import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// EPIC 8 Phase 1 — a service catalog only (categories/services/pricing/
// turnaround times). Deliberately a new module, not an extension of the
// existing ../laundry/ module (LaundryRequest, laundryService.ts,
// laundryStateMachine.ts) — that system is guest room-pickup requests
// tied to a reservation, with no service catalog at all, and is left
// completely untouched here. (EPIC 1 Phase D2: both catalog models now
// carry a direct propertyId, same as every other Business Unit table.)

export class ParentPropertyMismatchError extends Error {}

// --- Service Categories ---

export function listServiceCategories(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.laundryServiceCategory.findMany({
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
    tx.laundryServiceCategory.create({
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
    const existing = await tx.laundryServiceCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.laundryServiceCategory.update({ where: { id }, data: input });
  });
}

export class ServiceCategoryHasServicesError extends Error {}

export async function deleteServiceCategory(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.laundryServiceCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const serviceCount = await tx.laundryService.count({ where: { categoryId: id } });
    if (serviceCount > 0) throw new ServiceCategoryHasServicesError(id);
    await tx.laundryServiceCategory.delete({ where: { id } });
  });
}

// --- Services ---

export function listServices(tenantId: string, categoryId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.laundryService.findMany({
      where: { tenantId, categoryId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { category: { select: { id: true, name: true } } },
    }),
  );
}

export function createService(
  tenantId: string,
  propertyId: string,
  input: { categoryId: string; name: string; description?: string; price: number; turnaroundHours: number; displayOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const category = await tx.laundryServiceCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
    if (category.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.laundryService.create({
      data: {
        tenantId,
        propertyId,
        categoryId: input.categoryId,
        name: input.name,
        description: input.description,
        price: input.price,
        turnaroundHours: input.turnaroundHours,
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
    turnaroundHours?: number;
    categoryId?: string;
    displayOrder?: number;
    isActive?: boolean;
    isAvailable?: boolean;
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.laundryService.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    if (input.categoryId) {
      const category = await tx.laundryServiceCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
      if (category.propertyId !== existing.propertyId) throw new ParentPropertyMismatchError();
    }
    return tx.laundryService.update({ where: { id }, data: input });
  });
}

export async function deleteService(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.laundryService.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.laundryService.delete({ where: { id } });
  });
}

// --- Dashboard ---
// Deliberately no pickup/order metrics — no ordering flow exists yet
// this phase (matches every prior unit's getDashboardStats).
export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [categoryCount, totalServices, activeServices] = await Promise.all([
      tx.laundryServiceCategory.count({ where: { tenantId, propertyId } }),
      tx.laundryService.count({ where: { tenantId, propertyId } }),
      tx.laundryService.count({ where: { tenantId, propertyId, isActive: true } }),
    ]);

    return { categoryCount, totalServices, activeServices };
  });
}
