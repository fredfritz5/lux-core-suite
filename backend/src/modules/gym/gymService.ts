import type { GymMembershipStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// --- Membership Plans ---

export function listPlans(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.gymMembershipPlan.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { members: true } } },
    }),
  );
}

export function createPlan(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; price: number; durationDays: number; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.gymMembershipPlan.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        description: input.description,
        price: input.price,
        durationDays: input.durationDays,
        displayOrder: input.displayOrder ?? 0,
      },
    }),
  );
}

export async function updatePlan(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; price?: number; durationDays?: number; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymMembershipPlan.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymMembershipPlan.update({ where: { id }, data: input });
  });
}

export class PlanHasMembersError extends Error {}

export async function deletePlan(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.gymMembershipPlan.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const memberCount = await tx.gymMember.count({ where: { planId: id } });
    if (memberCount > 0) throw new PlanHasMembersError(id);
    await tx.gymMembershipPlan.delete({ where: { id } });
  });
}

// --- Dashboard ---
// Deliberately no revenue/attendance metrics — no check-in/POS transaction
// data exists yet this phase (matches restaurantService/spaService's
// getDashboardStats).
export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [planCount, members, trainerCount, fitnessAreaCount, equipmentCount] = await Promise.all([
      tx.gymMembershipPlan.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.gymMember.findMany({ where: { tenantId, propertyId }, select: { status: true } }),
      tx.gymTrainer.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.gymFitnessArea.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.gymEquipment.count({ where: { tenantId, propertyId, isActive: true } }),
    ]);

    const memberStatusCounts: Record<GymMembershipStatus, number> = {
      PENDING: 0,
      ACTIVE: 0,
      FROZEN: 0,
      EXPIRED: 0,
      SUSPENDED: 0,
      CANCELLED: 0,
    };
    for (const m of members) memberStatusCounts[m.status]++;

    return {
      planCount,
      memberCount: members.length,
      memberStatusCounts,
      trainerCount,
      fitnessAreaCount,
      equipmentCount,
    };
  });
}
