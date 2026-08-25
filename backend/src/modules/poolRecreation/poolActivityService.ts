import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

// --- Activity Categories ---

export function listActivityCategories(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.poolActivityCategory.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { activities: true } } },
    }),
  );
}

export function createActivityCategory(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.poolActivityCategory.create({
      data: { tenantId, propertyId, name: input.name, description: input.description, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateActivityCategory(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolActivityCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.poolActivityCategory.update({ where: { id }, data: input });
  });
}

export class ActivityCategoryHasActivitiesError extends Error {}

export async function deleteActivityCategory(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.poolActivityCategory.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const activityCount = await tx.poolActivity.count({ where: { categoryId: id } });
    if (activityCount > 0) throw new ActivityCategoryHasActivitiesError(id);
    await tx.poolActivityCategory.delete({ where: { id } });
  });
}

// --- Activities (sessions, day passes, lessons) ---

export function listActivities(tenantId: string, categoryId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.poolActivity.findMany({
      where: { tenantId, categoryId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { category: { select: { id: true, name: true } }, pool: { select: { id: true, name: true } } },
    }),
  );
}

export function createActivity(
  tenantId: string,
  propertyId: string,
  input: {
    categoryId: string;
    poolId?: string;
    name: string;
    description?: string;
    price: number;
    durationMinutes?: number;
    capacity?: number;
    displayOrder?: number;
  },
) {
  return withTenant(tenantId, async (tx) => {
    const category = await tx.poolActivityCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
    if (category.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    if (input.poolId) {
      const pool = await tx.poolArea.findUniqueOrThrow({ where: { id: input.poolId }, select: { propertyId: true } });
      if (pool.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    }
    return tx.poolActivity.create({
      data: {
        tenantId,
        propertyId,
        categoryId: input.categoryId,
        poolId: input.poolId,
        name: input.name,
        description: input.description,
        price: input.price,
        durationMinutes: input.durationMinutes,
        capacity: input.capacity,
        displayOrder: input.displayOrder ?? 0,
      },
    });
  });
}

export async function updateActivity(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    price?: number;
    durationMinutes?: number;
    capacity?: number;
    categoryId?: string;
    poolId?: string | null;
    displayOrder?: number;
    isActive?: boolean;
    isAvailable?: boolean;
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolActivity.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    if (input.categoryId) {
      const category = await tx.poolActivityCategory.findUniqueOrThrow({ where: { id: input.categoryId }, select: { propertyId: true } });
      if (category.propertyId !== existing.propertyId) throw new ParentPropertyMismatchError();
    }
    if (input.poolId) {
      const pool = await tx.poolArea.findUniqueOrThrow({ where: { id: input.poolId }, select: { propertyId: true } });
      if (pool.propertyId !== existing.propertyId) throw new ParentPropertyMismatchError();
    }
    return tx.poolActivity.update({ where: { id }, data: input });
  });
}

export async function deleteActivity(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolActivity.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.poolActivity.delete({ where: { id } });
  });
}
