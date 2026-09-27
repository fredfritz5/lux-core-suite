import type { GymMembershipStatus, Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { recordGenericPayment, initiateGatewayPayment } from "../payments/paymentService.js";
import { registerOrderSettlementHandler } from "../payments/orderSettlementRegistry.js";
import { getConfig } from "../businessUnits/businessUnitService.js";

const round2 = (n: number) => Math.round(n * 100) / 100;

// Tax/service-charge rates come from Gym's own settings page
// (dashboard.gym.settings.tsx) via the same generic
// BusinessUnitInstallation.settings bag every unit uses — see
// barOrderService.getBarOrderBalance's identical fix for the full
// reasoning (Restaurant gap-closure, applied here for parity).
async function applyTaxAndServiceCharge(tenantId: string, subtotal: number): Promise<number> {
  const settings = (await getConfig(tenantId, "gym")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxAmount = round2(subtotal * (taxRatePercent / 100));
  const serviceChargeAmount = round2(subtotal * (serviceChargePercent / 100));
  return round2(subtotal + taxAmount + serviceChargeAmount);
}

export class ParentPropertyMismatchError extends Error {}

export function listMembers(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.gymMember.findMany({
      where: { tenantId, propertyId },
      orderBy: { createdAt: "desc" },
      include: { plan: { select: { id: true, name: true } }, guest: { select: { id: true, name: true, phone: true } } },
    }),
  );
}

export function createMember(
  tenantId: string,
  propertyId: string,
  input: { planId: string; fullName: string; email?: string; phone?: string; startDate: string; endDate: string },
) {
  return withTenant(tenantId, async (tx) => {
    const plan = await tx.gymMembershipPlan.findUniqueOrThrow({ where: { id: input.planId }, select: { propertyId: true } });
    if (plan.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.gymMember.create({
      data: {
        tenantId,
        propertyId,
        planId: input.planId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
      },
    });
  });
}

// General details only — status is never part of this input. A member's
// status is a state-machine transition (see changeMembershipStatus below),
// not a field an edit form can set directly.
export async function updateMember(
  tenantId: string,
  id: string,
  input: { planId?: string; fullName?: string; email?: string; phone?: string; startDate?: string; endDate?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymMember.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymMember.update({
      where: { id },
      data: {
        planId: input.planId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        startDate: input.startDate ? new Date(input.startDate) : undefined,
        endDate: input.endDate ? new Date(input.endDate) : undefined,
      },
    });
  });
}

export async function deleteMember(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymMember.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymMember.delete({ where: { id } });
  });
}

// The explicit state machine the spec calls for — unlike Restaurant's
// table status or Spa's therapist availability, an invalid transition
// (e.g. CANCELLED -> ACTIVE) is rejected here, not just any authorized
// change allowed directly. No automatic date-based expiry this phase (that
// needs a scheduler, out of scope) — every transition is an explicit admin
// action validated against this table.
// EPIC 1 gap-closure — PENDING (a guest-submitted request, see
// requestMembership below) and FROZEN (a temporary pause distinct from
// CANCELLED/EXPIRED) added. SUSPENDED is kept as a legacy value (can't be
// removed from a live Postgres enum) but no new transition produces it —
// FROZEN is its replacement going forward.
const ALLOWED_TRANSITIONS: Record<GymMembershipStatus, GymMembershipStatus[]> = {
  PENDING: ["ACTIVE", "CANCELLED"],
  ACTIVE: ["FROZEN", "SUSPENDED", "CANCELLED", "EXPIRED"],
  FROZEN: ["ACTIVE", "CANCELLED"],
  SUSPENDED: ["ACTIVE", "CANCELLED"],
  EXPIRED: ["ACTIVE", "CANCELLED"],
  CANCELLED: [],
};

export class InvalidMembershipTransitionError extends Error {
  constructor(
    public readonly from: GymMembershipStatus,
    public readonly to: GymMembershipStatus,
  ) {
    super(`Cannot change membership status from ${from} to ${to}`);
  }
}

export async function changeMembershipStatus(tenantId: string, id: string, status: GymMembershipStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const member = await tx.gymMember.findUniqueOrThrow({ where: { id }, select: { status: true, propertyId: true } });
    assertPropertyContextMatch(member.propertyId, contextPropertyId);
    if (member.status !== status && !ALLOWED_TRANSITIONS[member.status].includes(status)) {
      throw new InvalidMembershipTransitionError(member.status, status);
    }
    return tx.gymMember.update({ where: { id }, data: { status } });
  });
}

// EPIC 1 gap-closure — a hotel guest self-submitting a membership
// request via the Guest Portal. Distinct from sellMembership: no payment
// is collected here (the guest hasn't shown up at the desk yet), the
// member row lands at PENDING, and staff activates it in person via
// activateMembership once the guest arrives and pays.
export function requestMembership(
  tenantId: string,
  propertyId: string,
  input: { planId: string; fullName: string; email?: string; phone?: string; guestId?: string; startDate: string; endDate: string },
) {
  return withTenant(tenantId, async (tx) => {
    const plan = await tx.gymMembershipPlan.findUniqueOrThrow({ where: { id: input.planId }, select: { propertyId: true } });
    if (plan.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.gymMember.create({
      data: {
        tenantId,
        propertyId,
        planId: input.planId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        guestId: input.guestId,
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
        status: "PENDING",
      },
      include: { plan: true },
    });
  });
}

export class MemberNotPendingError extends Error {
  constructor() {
    super("Only a PENDING membership request can be activated.");
  }
}

// The staff-side counterpart to requestMembership — collects payment and
// flips PENDING -> ACTIVE in one step, same shape as sellMembership but
// for a member row that already exists.
export async function activateMembership(tenantId: string, id: string, input: { method: "CASH" | "CARD" }, contextPropertyId?: string) {
  // Read + validate inside a short transaction; the CARD branch below
  // makes a slow external HTTP call to Razzo Pay (initiateGatewayPayment)
  // and must not hold a Prisma interactive transaction open for that —
  // same split payBarOrder/payKitchenOrder already use.
  const { member, amount } = await withTenant(tenantId, async (tx) => {
    const member = await tx.gymMember.findUniqueOrThrow({ where: { id }, include: { plan: true } });
    assertPropertyContextMatch(member.propertyId, contextPropertyId);
    if (member.status !== "PENDING") throw new MemberNotPendingError();
    const amount = await applyTaxAndServiceCharge(tenantId, Number(member.plan.price));
    return { member, amount };
  });

  if (input.method === "CARD") {
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId: member.propertyId,
      businessUnitId: "gym",
      referenceType: "gym_membership",
      referenceId: member.id,
      amount,
      method: "CARD",
      transactionDesc: `Gym Membership ${member.id}`,
    });
    // Stays PENDING (not yet ACTIVE) until the gateway webhook confirms
    // payment, at which point settleGymMembershipIfPending (below) flips
    // it to ACTIVE via the orderSettlementRegistry — mirrors the CASH
    // branch below, which does the same thing inline instead.
    return { ...member, paymentPending: true, checkoutUrl: payment.checkoutUrl ?? undefined, paymentId: payment.id };
  }

  return withTenant(tenantId, async (tx) => {
    await recordGenericPayment(tenantId, {
      propertyId: member.propertyId,
      businessUnitId: "gym",
      amount,
      method: "CASH",
      referenceType: "gym_membership",
      referenceId: member.id,
    });

    return tx.gymMember.update({ where: { id }, data: { status: "ACTIVE" } });
  });
}

// Phase D3 — Gym's own "Order": unlike Bar/Coffee Shop/Spa/Conference/
// Pool/Transportation, Gym gets no new order/booking table. GymMember is
// already the domain-shaped transaction record a gym actually sells — a
// membership, not a cart or an appointment — so the Master POS proof
// point here is a real membership sale that creates the member row and
// records payment through the same shared, generalized Payment model
// (businessUnitId: "gym", referenceType: "gym_membership") in one step,
// rather than inventing a parallel model that would just duplicate
// GymMember's own fields.
export async function sellMembership(
  tenantId: string,
  propertyId: string,
  input: { planId: string; fullName: string; email?: string; phone?: string; startDate: string; endDate: string; method: "CASH" | "CARD" },
) {
  const { member, amount } = await withTenant(tenantId, async (tx) => {
    const plan = await tx.gymMembershipPlan.findUniqueOrThrow({ where: { id: input.planId }, select: { propertyId: true, price: true } });
    if (plan.propertyId !== propertyId) throw new ParentPropertyMismatchError();

    const member = await tx.gymMember.create({
      data: {
        tenantId,
        propertyId,
        planId: input.planId,
        fullName: input.fullName,
        email: input.email,
        phone: input.phone,
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
      },
    });

    const amount = await applyTaxAndServiceCharge(tenantId, Number(plan.price));
    return { member, amount };
  });

  if (input.method === "CARD") {
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId,
      businessUnitId: "gym",
      referenceType: "gym_membership",
      referenceId: member.id,
      amount,
      method: "CARD",
      transactionDesc: `Gym Membership ${member.id}`,
    });
    // The member row is created ACTIVE immediately regardless of payment
    // method (GymMember.status defaults to ACTIVE — see schema.prisma),
    // same as before this pass; only the payment itself is now pending
    // until the gateway confirms it.
    return { ...member, paymentPending: true, checkoutUrl: payment.checkoutUrl ?? undefined, paymentId: payment.id };
  }

  await recordGenericPayment(tenantId, {
    propertyId,
    businessUnitId: "gym",
    amount,
    method: "CASH",
    referenceType: "gym_membership",
    referenceId: member.id,
  });

  return member;
}

// Razzo Pay integration (2026-09-15) — closes the gap
// activateMembership's own CARD branch flags: a CARD payment only
// completes asynchronously (the gateway webhook), so this is what
// flips a still-PENDING member to ACTIVE once it does, mirroring the
// CASH branch there. sellMembership shares the same "gym_membership"
// referenceType but creates the member ACTIVE immediately either way
// (see its own comment) — this is a no-op for that case, since the
// member is never PENDING by the time a webhook for it could arrive.
// Idempotent/defensive, same shape as
// barOrderService.settleBarOrderIfFullyPaid.
async function settleGymMembershipIfPending(tx: Prisma.TransactionClient, tenantId: string, memberId: string): Promise<void> {
  const member = await tx.gymMember.findUnique({ where: { id: memberId } });
  if (!member || member.status !== "PENDING") return;
  await tx.gymMember.update({ where: { id: memberId }, data: { status: "ACTIVE" } });
}

registerOrderSettlementHandler("gym_membership", settleGymMembershipIfPending);
