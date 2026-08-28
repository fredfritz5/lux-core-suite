import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { resolveItemNameAndPrice } from "./polymorphicItem.js";

export class ParentPropertyMismatchError extends Error {}

export async function listCombos(tenantId: string, propertyId?: string) {
  const combos = await withTenant(tenantId, (tx) =>
    tx.combo.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { components: { orderBy: [{ choiceGroupId: "asc" }, { displayOrder: "asc" }] } },
    }),
  );

  // Enrich each component with its current item name/variant name for
  // display — never stored on ComboComponent itself, since that's not a
  // snapshot (it's live config, unlike KitchenOrderItemComboSelection,
  // which snapshots at order time).
  return withTenant(tenantId, async (tx) => {
    const enriched = [];
    for (const combo of combos) {
      const components = await Promise.all(
        combo.components.map(async (c) => {
          const { name } = await resolveItemNameAndPrice(tx, c.itemType, c.itemId);
          const variant = c.variantId ? await tx.itemVariant.findUnique({ where: { id: c.variantId }, select: { name: true } }) : null;
          return { ...c, itemName: name, variantName: variant?.name ?? null };
        }),
      );
      enriched.push({ ...combo, components });
    }
    return enriched;
  });
}

interface ComboComponentInput {
  itemType: string;
  itemId: string;
  variantId?: string;
  quantity?: number;
  choiceGroupId?: string;
  displayOrder?: number;
}

interface CreateComboInput {
  name: string;
  description?: string;
  price: number;
  displayOrder?: number;
  components: ComboComponentInput[];
}

export function createCombo(tenantId: string, propertyId: string, businessUnitId: string, input: CreateComboInput) {
  return withTenant(tenantId, (tx) =>
    tx.combo.create({
      data: {
        tenantId,
        propertyId,
        businessUnitId,
        name: input.name,
        description: input.description,
        price: input.price,
        displayOrder: input.displayOrder ?? 0,
        components: {
          create: input.components.map((c) => ({
            tenantId,
            itemType: c.itemType,
            itemId: c.itemId,
            variantId: c.variantId,
            quantity: c.quantity ?? 1,
            choiceGroupId: c.choiceGroupId,
            displayOrder: c.displayOrder ?? 0,
          })),
        },
      },
      include: { components: true },
    }),
  );
}

export async function updateCombo(
  tenantId: string,
  id: string,
  input: Partial<{ name: string; description: string; price: number; isActive: boolean; isGuestVisible: boolean; displayOrder: number }>,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.combo.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.combo.update({ where: { id }, data: input });
  });
}

export async function deleteCombo(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.combo.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    await tx.comboComponent.deleteMany({ where: { comboId: id } });
    return tx.combo.delete({ where: { id } });
  });
}
