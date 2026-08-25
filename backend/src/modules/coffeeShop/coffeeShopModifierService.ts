import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

// --- Modifier Groups ---

export function listModifierGroups(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.coffeeShopModifierGroup.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { modifiers: { orderBy: { displayOrder: "asc" } }, _count: { select: { menuItemLinks: true } } },
    }),
  );
}

export function createModifierGroup(
  tenantId: string,
  propertyId: string,
  input: { name: string; minSelect?: number; maxSelect?: number; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.coffeeShopModifierGroup.create({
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
    const existing = await tx.coffeeShopModifierGroup.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.coffeeShopModifierGroup.update({ where: { id }, data: input });
  });
}

// A modifier group is independently meaningful — reused across many menu
// items ("Size" applies to every drink) — so unlike its own modifiers
// (which cascade with it, no independent meaning), a group linked to any
// item can't be deleted until unlinked everywhere. Matches the
// category/item hard-block pattern.
export class ModifierGroupInUseError extends Error {}

export async function deleteModifierGroup(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.coffeeShopModifierGroup.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const linkCount = await tx.coffeeShopMenuItemModifierGroup.count({ where: { modifierGroupId: id } });
    if (linkCount > 0) throw new ModifierGroupInUseError(id);
    await tx.coffeeShopModifier.deleteMany({ where: { groupId: id } });
    await tx.coffeeShopModifierGroup.delete({ where: { id } });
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
    const group = await tx.coffeeShopModifierGroup.findUniqueOrThrow({ where: { id: groupId }, select: { propertyId: true } });
    assertPropertyContextMatch(group.propertyId, contextPropertyId);
    return tx.coffeeShopModifier.create({
      data: {
        tenantId,
        propertyId: group.propertyId,
        groupId,
        name: input.name,
        priceDelta: input.priceDelta ?? 0,
        displayOrder: input.displayOrder ?? 0,
      },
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
    const existing = await tx.coffeeShopModifier.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.coffeeShopModifier.update({ where: { id }, data: input });
  });
}

export async function removeModifier(tenantId: string, groupId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const group = await tx.coffeeShopModifierGroup.findUniqueOrThrow({ where: { id: groupId }, select: { propertyId: true } });
    assertPropertyContextMatch(group.propertyId, contextPropertyId);
    return tx.coffeeShopModifier.deleteMany({ where: { id, groupId } });
  });
}

// --- Menu Item <-> Modifier Group links ---

export async function linkModifierGroupToItem(tenantId: string, menuItemId: string, modifierGroupId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const menuItem = await tx.coffeeShopMenuItem.findUniqueOrThrow({ where: { id: menuItemId }, select: { propertyId: true } });
    assertPropertyContextMatch(menuItem.propertyId, contextPropertyId);
    const group = await tx.coffeeShopModifierGroup.findUniqueOrThrow({ where: { id: modifierGroupId }, select: { propertyId: true } });
    if (group.propertyId !== menuItem.propertyId) throw new ParentPropertyMismatchError();
    return tx.coffeeShopMenuItemModifierGroup.create({
      data: { tenantId, propertyId: menuItem.propertyId, menuItemId, modifierGroupId },
    });
  });
}

export async function unlinkModifierGroupFromItem(
  tenantId: string,
  menuItemId: string,
  modifierGroupId: string,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const menuItem = await tx.coffeeShopMenuItem.findUniqueOrThrow({ where: { id: menuItemId }, select: { propertyId: true } });
    assertPropertyContextMatch(menuItem.propertyId, contextPropertyId);
    return tx.coffeeShopMenuItemModifierGroup.deleteMany({ where: { menuItemId, modifierGroupId } });
  });
}
