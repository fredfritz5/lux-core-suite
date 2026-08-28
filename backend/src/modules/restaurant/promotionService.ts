import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// Restaurant Business Unit Program — promo-code CRUD. The actual
// redemption logic (validity window, usage limits, computing the
// discount, writing it onto a KitchenOrder) lives in kitchenService.ts
// alongside applyKitchenOrderDiscount, since it needs deep access to an
// order's own items/balance math — this file only manages the
// Promotion catalog itself.
//
// EPIC 1 gap-closure — businessUnitId and scopeItemType/scopeItemId are
// now polymorphic (same convention as ItemVariant/Combo), so this same
// service is reusable by Bar/Coffee Shop's own promotion routes once
// they're built, not Restaurant-exclusive. resolveScopeName only knows
// "menu_item"/"menu_category" today (Restaurant is still the only real
// caller) — a future Bar/Coffee Shop adopter extends the switch, not the
// schema, same pattern as polymorphicItem.ts.

export class PromotionScopeRequiresTargetError extends Error {
  constructor() {
    super("A category- or item-scoped promotion needs a category or item selected.");
  }
}

async function resolveScopeName(tx: Prisma.TransactionClient, itemType: string | null, itemId: string | null): Promise<string | null> {
  if (!itemType || !itemId) return null;
  if (itemType === "menu_category") {
    const category = await tx.menuCategory.findUnique({ where: { id: itemId }, select: { name: true } });
    return category?.name ?? null;
  }
  if (itemType === "menu_item") {
    const item = await tx.menuItem.findUnique({ where: { id: itemId }, select: { name: true } });
    return item?.name ?? null;
  }
  return null;
}

export function listPromotions(tenantId: string, propertyId?: string, businessUnitId?: string) {
  return withTenant(tenantId, async (tx) => {
    const promotions = await tx.promotion.findMany({
      where: { tenantId, propertyId, businessUnitId },
      orderBy: { createdAt: "desc" },
    });
    return Promise.all(
      promotions.map(async (promotion) => ({
        ...promotion,
        scopeItemName: await resolveScopeName(tx, promotion.scopeItemType, promotion.scopeItemId),
      })),
    );
  });
}

interface CreatePromotionInput {
  code: string;
  name: string;
  description?: string;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT";
  value: number;
  scope?: "ORDER" | "CATEGORY" | "ITEM";
  scopeItemType?: string;
  scopeItemId?: string;
  minOrderAmount?: number;
  startsAt?: Date;
  endsAt?: Date;
  usageLimit?: number;
  usageLimitPerGuest?: number;
}

export async function createPromotion(tenantId: string, propertyId: string, businessUnitId: string, input: CreatePromotionInput) {
  const scope = input.scope ?? "ORDER";
  if (scope !== "ORDER" && (!input.scopeItemType || !input.scopeItemId)) throw new PromotionScopeRequiresTargetError();

  return withTenant(tenantId, (tx) =>
    tx.promotion.create({
      data: {
        tenantId,
        propertyId,
        businessUnitId,
        code: input.code.trim().toUpperCase(),
        name: input.name,
        description: input.description,
        discountType: input.discountType,
        value: input.value,
        scope,
        scopeItemType: scope !== "ORDER" ? input.scopeItemType : undefined,
        scopeItemId: scope !== "ORDER" ? input.scopeItemId : undefined,
        minOrderAmount: input.minOrderAmount,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        usageLimit: input.usageLimit,
        usageLimitPerGuest: input.usageLimitPerGuest,
      },
    }),
  );
}

export async function updatePromotion(
  tenantId: string,
  id: string,
  input: Partial<{
    name: string;
    description: string;
    value: number;
    minOrderAmount: number | null;
    startsAt: Date | null;
    endsAt: Date | null;
    usageLimit: number | null;
    usageLimitPerGuest: number | null;
    isActive: boolean;
  }>,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.promotion.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.promotion.update({ where: { id }, data: input });
  });
}

export async function deletePromotion(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.promotion.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.promotion.delete({ where: { id } });
  });
}
