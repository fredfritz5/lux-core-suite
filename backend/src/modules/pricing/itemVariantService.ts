import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// Restaurant Business Unit Program, Phase 2 — see schema.prisma's
// ItemVariant comment for why this is polymorphic (itemType, itemId)
// rather than a hard FK per catalog. itemType "menu_item" is the only
// one any caller uses today (Kitchen/Restaurant); Bar/Coffee Shop/etc.
// can start passing their own itemType later against this same table.

export function listItemVariants(tenantId: string, itemType: string, itemId: string) {
  return withTenant(tenantId, (tx) =>
    tx.itemVariant.findMany({
      where: { tenantId, itemType, itemId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
  );
}

interface CreateItemVariantInput {
  itemType: string;
  itemId: string;
  name: string;
  priceOverride: number;
  costOverride?: number;
  sku?: string;
  prepTimeMinutes?: number;
  isDefault?: boolean;
  displayOrder?: number;
}

export function createItemVariant(tenantId: string, propertyId: string, input: CreateItemVariantInput) {
  return withTenant(tenantId, (tx) =>
    tx.itemVariant.create({
      data: {
        tenantId,
        propertyId,
        itemType: input.itemType,
        itemId: input.itemId,
        name: input.name,
        priceOverride: input.priceOverride,
        costOverride: input.costOverride,
        sku: input.sku,
        prepTimeMinutes: input.prepTimeMinutes,
        isDefault: input.isDefault ?? false,
        displayOrder: input.displayOrder ?? 0,
      },
    }),
  );
}

export async function updateItemVariant(
  tenantId: string,
  id: string,
  input: Partial<{
    name: string;
    priceOverride: number;
    costOverride: number;
    sku: string;
    prepTimeMinutes: number;
    isActive: boolean;
    isDefault: boolean;
    displayOrder: number;
  }>,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.itemVariant.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.itemVariant.update({ where: { id }, data: input });
  });
}

export async function deleteItemVariant(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.itemVariant.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.itemVariant.delete({ where: { id } });
  });
}
