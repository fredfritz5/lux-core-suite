import type { Prisma, SubscriptionStatus } from "@prisma/client";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";

// SUBSCRIPTION/ENTITLEMENT answers "what is this organization allowed to
// use." BusinessUnitInstallation (see businessUnitService.ts, Platform
// Consolidation Phase B) answers "what is actually active, and where."
// These are deliberately separate — see schema.prisma's header comment on
// the Subscription block for the full reasoning.

const STATUSES_THAT_GRANT_ACCESS: SubscriptionStatus[] = ["TRIAL", "ACTIVE", "PAST_DUE"];

export class SubscriptionPlanNotFoundError extends Error {}
export class SubscriptionAlreadyExistsError extends Error {}
export class SubscriptionNotFoundError extends Error {}

// Thrown when a requested set of Business Units exceeds a plan's
// maxBusinessUnits — carries the plan and the count so the caller (an API
// route) can return a clear, specific validation error rather than a
// generic one. Never silently trims the selection.
export class PlanEntitlementError extends Error {
  constructor(
    public readonly planKey: string,
    public readonly maxBusinessUnits: number,
    public readonly requestedCount: number,
  ) {
    super(`The "${planKey}" plan allows up to ${maxBusinessUnits} Business Unit(s) — ${requestedCount} were selected.`);
  }
}

export function listPlans() {
  return prisma.subscriptionPlan.findMany({ where: { status: "ACTIVE" }, orderBy: { displayOrder: "asc" } });
}

// A tenant with no Subscription row at all is grandfathered — every
// tenant that existed before this model shipped keeps working exactly as
// before. Only tenants that actually have a Subscription go through real
// entitlement enforcement.
export async function getSubscription(tenantId: string) {
  return withTenant(tenantId, (tx) =>
    tx.subscription.findUnique({
      where: { tenantId },
      include: { plan: true, entitlements: { where: { revokedAt: null } } },
    }),
  );
}

// The count-only check — validates *how many* Business Units were
// requested against the plan's maxBusinessUnits, not which specific ones
// (every plan can include any registered unit up to its limit). Registry
// membership (is "spa" even a real business unit id) is validated
// separately, where it already was, in tenantRoutes.ts.
export function validateBusinessUnitSelection(plan: { key: string; maxBusinessUnits: number | null }, businessUnitIds: string[]): void {
  if (plan.maxBusinessUnits !== null && businessUnitIds.length > plan.maxBusinessUnits) {
    throw new PlanEntitlementError(plan.key, plan.maxBusinessUnits, businessUnitIds.length);
  }
}

// Thrown when creating a Property (at signup or via POST /properties)
// would push the tenant's total Property count past its plan's
// maxProperties — same "never silently trim, always explain" contract
// as PlanEntitlementError.
export class BranchLimitExceededError extends Error {
  constructor(
    public readonly planKey: string,
    public readonly maxProperties: number,
    public readonly currentCount: number,
    public readonly requestedCount: number,
  ) {
    super(
      `The "${planKey}" plan allows up to ${maxProperties} branch(es) — this tenant already has ${currentCount} and requested ${requestedCount} more.`,
    );
  }
}

// Pure count check against an already-resolved plan — used both by
// assertBranchLimit below (an existing tenant adding a branch, plan read
// from its current Subscription) and directly by POST /tenants (a brand
// new tenant has no Subscription row yet at the point its initial
// branches are created, only the planId it's about to subscribe to).
export function checkBranchLimit(plan: { key: string; maxProperties: number | null }, currentCount: number, additionalCount: number): void {
  if (plan.maxProperties === null) return;
  if (currentCount + additionalCount > plan.maxProperties) {
    throw new BranchLimitExceededError(plan.key, plan.maxProperties, currentCount, additionalCount);
  }
}

// The maxProperties counterpart to validateBusinessUnitSelection, for an
// EXISTING tenant (e.g. POST /properties adding a branch post-signup) —
// same grandfather rule as isBusinessUnitEntitled: a tenant with no
// Subscription row at all predates entitlements and is unrestricted.
// additionalCount is how many NEW Properties are about to be created,
// not the total desired.
export async function assertBranchLimit(tenantId: string, additionalCount: number, tx: Prisma.TransactionClient): Promise<void> {
  const subscription = await tx.subscription.findUnique({ where: { tenantId }, include: { plan: true } });
  if (!subscription) return; // grandfathered — no Subscription row, no restriction

  const currentCount = await tx.property.count({ where: { tenantId } });
  checkBranchLimit(subscription.plan, currentCount, additionalCount);
}

// Composes inside POST /tenants's existing prisma.$transaction via the
// optional tx param — same pattern as businessUnitService.ts's installUnit.
// Starts in TRIAL, never a fabricated "paid" status — an honest, clearly
// labeled non-payment state until a real payment provider confirms
// otherwise (see subscriptionPaymentProvider.ts).
export async function createSubscription(
  tenantId: string,
  planId: string,
  businessUnitIds: string[],
  tx: Prisma.TransactionClient,
) {
  const plan = await tx.subscriptionPlan.findUnique({ where: { id: planId } });
  if (!plan) throw new SubscriptionPlanNotFoundError(planId);
  validateBusinessUnitSelection(plan, businessUnitIds);

  const existing = await tx.subscription.findUnique({ where: { tenantId } });
  if (existing) throw new SubscriptionAlreadyExistsError(tenantId);

  const trialEndsAt = new Date();
  trialEndsAt.setDate(trialEndsAt.getDate() + 30);

  const subscription = await tx.subscription.create({
    data: { tenantId, planId, status: "TRIAL", trialEndsAt },
  });

  await tx.subscriptionEntitlement.createMany({
    data: businessUnitIds.map((businessUnitId) => ({ tenantId, subscriptionId: subscription.id, businessUnitId })),
  });

  await tx.subscriptionEvent.create({
    data: { tenantId, subscriptionId: subscription.id, type: "created", toPlanId: planId, toStatus: "TRIAL" },
  });

  return subscription;
}

// The real, backend-authoritative answer to "is this organization
// entitled to use Business Unit X" — composed into the existing gate
// functions (businessUnitMiddleware.ts, guestPortalAccessMiddleware.ts)
// alongside isBusinessUnitActive, never in place of it.
export async function isBusinessUnitEntitled(tenantId: string, businessUnitId: string): Promise<boolean> {
  const subscription = await withTenant(tenantId, (tx) =>
    tx.subscription.findUnique({
      where: { tenantId },
      include: { entitlements: { where: { businessUnitId, revokedAt: null } } },
    }),
  );

  // Grandfathered — no Subscription row means this tenant predates the
  // entitlement system (or was created without one, e.g. an internal test
  // tenant), so nothing is restricted for it.
  if (!subscription) return true;

  if (!STATUSES_THAT_GRANT_ACCESS.includes(subscription.status)) return false;
  return subscription.entitlements.length > 0;
}

// The set of businessUnitIds a tenant is currently entitled to (active
// entitlements only) — used by listActiveForNav to filter nav, and by the
// upgrade-diff calculation below.
export async function listEntitledBusinessUnitIds(tenantId: string): Promise<Set<string> | null> {
  const subscription = await withTenant(tenantId, (tx) =>
    tx.subscription.findUnique({ where: { tenantId }, include: { entitlements: { where: { revokedAt: null } } } }),
  );
  if (!subscription) return null; // null = grandfathered / unrestricted, distinct from an empty Set
  if (!STATUSES_THAT_GRANT_ACCESS.includes(subscription.status)) return new Set();
  return new Set(subscription.entitlements.map((e) => e.businessUnitId));
}

export interface PlanChangeResult {
  subscription: { id: string; planId: string; status: SubscriptionStatus };
  // Count-based, not a specific unit list — every plan can include any
  // registered Business Unit up to its limit, there's no fixed per-plan
  // allowlist. null = unlimited (Enterprise). The frontend computes
  // "which specific units you could now add" itself, as
  // getBusinessUnitCatalog() minus the tenant's currently-entitled set.
  additionalRoom: number | null;
}

export class DowngradeBlockedError extends Error {
  constructor(public readonly unitsRequiringDeselection: string[]) {
    super(
      `This plan only allows ${unitsRequiringDeselection.length < 1 ? "fewer" : "up to"} Business Units than are currently entitled. Deselect first: ${unitsRequiringDeselection.join(", ")}`,
    );
  }
}

// The upgrade/downgrade entry point (Section 16/Section 31 Test 8-9).
// Never auto-installs newly entitled units (grant is separate from
// install — see the schema header comment), and never silently revokes
// entitlements on a downgrade that would orphan currently-entitled units.
export async function changePlan(tenantId: string, newPlanId: string): Promise<PlanChangeResult> {
  return withTenant(tenantId, async (tx) => {
    const subscription = await tx.subscription.findUnique({
      where: { tenantId },
      include: { entitlements: { where: { revokedAt: null } }, plan: true },
    });
    if (!subscription) throw new SubscriptionNotFoundError(tenantId);

    const newPlan = await tx.subscriptionPlan.findUnique({ where: { id: newPlanId } });
    if (!newPlan) throw new SubscriptionPlanNotFoundError(newPlanId);

    const currentlyEntitled = subscription.entitlements.map((e) => e.businessUnitId);

    if (newPlan.maxBusinessUnits !== null && currentlyEntitled.length > newPlan.maxBusinessUnits) {
      // Downgrade protection — report which units would need explicit
      // deselection first, never silently revoke them or disable their
      // installations.
      throw new DowngradeBlockedError(currentlyEntitled);
    }

    await tx.subscription.update({ where: { tenantId }, data: { planId: newPlanId } });
    await tx.subscriptionEvent.create({
      data: {
        tenantId,
        subscriptionId: subscription.id,
        type: "plan_changed",
        fromPlanId: subscription.planId,
        toPlanId: newPlanId,
      },
    });

    // Grant only — the newly-allowed room under the new plan's limit,
    // beyond what's already entitled. Doesn't force the customer to fill
    // it; they choose which additional units to entitle/install later
    // (Section 16 step 7: "make newly entitled Business Units available
    // for activation," not "activate them").
    const additionalRoom = newPlan.maxBusinessUnits === null ? null : newPlan.maxBusinessUnits - currentlyEntitled.length;
    return { subscription: { id: subscription.id, planId: newPlanId, status: subscription.status }, additionalRoom };
  });
}

// Grants (or un-revokes) entitlement to a specific Business Unit under
// the tenant's current plan — the actual "fill the newly available room"
// action an Owner takes after an upgrade, kept separate from changePlan
// itself so upgrading the plan and choosing what to do with the new room
// are two distinct, explicit steps (never bundled/implicit).
export async function grantEntitlement(tenantId: string, businessUnitId: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const subscription = await tx.subscription.findUnique({
      where: { tenantId },
      include: { plan: true, entitlements: { where: { revokedAt: null } } },
    });
    if (!subscription) throw new SubscriptionNotFoundError(tenantId);

    const alreadyEntitled = subscription.entitlements.some((e) => e.businessUnitId === businessUnitId);
    if (alreadyEntitled) return;

    if (subscription.plan.maxBusinessUnits !== null && subscription.entitlements.length >= subscription.plan.maxBusinessUnits) {
      throw new PlanEntitlementError(subscription.plan.key, subscription.plan.maxBusinessUnits, subscription.entitlements.length + 1);
    }

    await tx.subscriptionEntitlement.upsert({
      where: { tenantId_businessUnitId: { tenantId, businessUnitId } },
      create: { tenantId, subscriptionId: subscription.id, businessUnitId },
      update: { revokedAt: null, subscriptionId: subscription.id, grantedAt: new Date() },
    });
  });
}

export async function setSubscriptionStatus(tenantId: string, status: SubscriptionStatus): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const subscription = await tx.subscription.findUnique({ where: { tenantId } });
    if (!subscription) throw new SubscriptionNotFoundError(tenantId);
    await tx.subscription.update({
      where: { tenantId },
      data: { status, cancelledAt: status === "CANCELLED" ? new Date() : subscription.cancelledAt },
    });
    await tx.subscriptionEvent.create({
      data: { tenantId, subscriptionId: subscription.id, type: "status_changed", fromStatus: subscription.status, toStatus: status },
    });
  });
}

// Cross-tenant listing for Super Admin — same RLS-safe per-tenant
// withTenant pattern as businessUnitService.ts's
// listAllInstallationsForSuperAdmin.
export async function getSubscriptionForSuperAdmin(tenantId: string) {
  return getSubscription(tenantId);
}

// One round trip for the Super Admin Billing panel instead of N+1 —
// mirrors listAllInstallationsForSuperAdmin's exact shape (fetch the
// plain tenant list first since `tenants` has no RLS, then withTenant
// once per tenant for the RLS-protected subscription row).
export async function listAllSubscriptionsForSuperAdmin() {
  const tenants = await prisma.tenant.findMany({ select: { id: true, name: true, slug: true } });

  const perTenant = await Promise.all(
    tenants.map(async (tenant) => {
      const subscription = await getSubscription(tenant.id);
      return subscription ? { ...subscription, tenant } : null;
    }),
  );

  return perTenant.filter((s): s is NonNullable<typeof s> => s !== null);
}
