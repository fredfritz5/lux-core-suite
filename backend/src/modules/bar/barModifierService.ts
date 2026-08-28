import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// EPIC 1 gap-closure — Bar's own reusable modifier-group library,
// mirroring coffeeShopModifierService.ts exactly (drink in place of
// menuItem) — Bar previously had zero modifier infrastructure.

export class ParentPropertyMismatchError extends Error {}

// --- Modifier Groups ---

export function listModifierGroups(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.barModifierGroup.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { modifiers: { orderBy: { displayOrder: "asc" } }, _count: { select: { drinkLinks: true } } },
    }),
  );
}

export function createModifierGroup(
  tenantId: string,
  propertyId: string,
  input: { name: string; minSelect?: number; maxSelect?: number; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.barModifierGroup.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        minSelect: input.minSelect ?? 0,
        maxSelect: input.maxSelect ?? 1,
        displayOrder: input.displayOrder ?? 0,
      },
    }),
  );
}

export async function updateModifierGroup(
  tenantId: string,
  id: string,
  input: { name?: string; minSelect?: number; maxSelect?: number; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.barModifierGroup.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.barModifierGroup.update({ where: { id }, data: input });
  });
}

// A modifier group is independently meaningful — reused across many
// drinks — so unlike its own modifiers (which cascade with it), a group
// linked to any drink can't be deleted until unlinked everywhere. Same
// hard-block pattern as coffeeShopModifierService.deleteModifierGroup.
export class ModifierGroupInUseError extends Error {}

export async function deleteModifierGroup(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.barModifierGroup.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const linkCount = await tx.barDrinkModifierGroup.count({ where: { modifierGroupId: id } });
    if (linkCount > 0) throw new ModifierGroupInUseError(id);
    await tx.barModifier.deleteMany({ where: { groupId: id } });
    await tx.barModifierGroup.delete({ where: { id } });
  });
}

// --- Modifiers (options within a group) ---

export async function addModifier(
  tenantId: string,
  groupId: string,
  input: { name: string; priceDelta?: number; displayOrder?: number },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const group = await tx.barModifierGroup.findUniqueOrThrow({ where: { id: groupId }, select: { propertyId: true } });
    assertPropertyContextMatch(group.propertyId, contextPropertyId);
    return tx.barModifier.create({
      data: { tenantId, propertyId: group.propertyId, groupId, name: input.name, priceDelta: input.priceDelta ?? 0, displayOrder: input.displayOrder ?? 0 },
    });
  });
}

export async function updateModifier(
  tenantId: string,
  id: string,
  input: { name?: string; priceDelta?: number; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.barModifier.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.barModifier.update({ where: { id }, data: input });
  });
}

export async function removeModifier(tenantId: string, groupId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const group = await tx.barModifierGroup.findUniqueOrThrow({ where: { id: groupId }, select: { propertyId: true } });
    assertPropertyContextMatch(group.propertyId, contextPropertyId);
    return tx.barModifier.deleteMany({ where: { id, groupId } });
  });
}

// --- Drink <-> Modifier Group links ---

export async function linkModifierGroupToDrink(tenantId: string, drinkId: string, modifierGroupId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const drink = await tx.barDrink.findUniqueOrThrow({ where: { id: drinkId }, select: { propertyId: true } });
    assertPropertyContextMatch(drink.propertyId, contextPropertyId);
    const group = await tx.barModifierGroup.findUniqueOrThrow({ where: { id: modifierGroupId }, select: { propertyId: true } });
    if (group.propertyId !== drink.propertyId) throw new ParentPropertyMismatchError();
    return tx.barDrinkModifierGroup.create({ data: { tenantId, propertyId: drink.propertyId, drinkId, modifierGroupId } });
  });
}

export async function unlinkModifierGroupFromDrink(tenantId: string, drinkId: string, modifierGroupId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const drink = await tx.barDrink.findUniqueOrThrow({ where: { id: drinkId }, select: { propertyId: true } });
    assertPropertyContextMatch(drink.propertyId, contextPropertyId);
    return tx.barDrinkModifierGroup.deleteMany({ where: { drinkId, modifierGroupId } });
  });
}
