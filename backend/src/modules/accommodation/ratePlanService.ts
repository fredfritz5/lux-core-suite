import { createHash } from "node:crypto";
import {
  AccommodationRateBasis,
  AccommodationRatePlanStatus,
  AccommodationRateLineKind,
  type AccommodationOperatingModel,
  Prisma,
} from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";
import { withRoomLock } from "../../shared/redis/roomLock.js";
import { createReservationInTx } from "../reservations/reservationService.js";
import { resolveEffectiveModels } from "./accommodationModelService.js";
import { eligibleModelsOn, loadEligibility } from "./unitService.js";
import { getUnitAvailability } from "./availabilityService.js";
import { lockUnitFamily } from "./occupancy.js";
import { addDays, assertValidStayDates, formatDate, toUtcDateOnly } from "./stayDates.js";
import { priceAccommodationStay, applyAgreedPricing, flatTotalBreakdown, AccommodationPricingError, type AccommodationPriceBreakdown, type AgreedPricing, type AgreedPricingSnapshot } from "./accommodationPricing.js";
import { applyCommercialPolicy, commercialPolicyRulesSchema, isIsoCurrency } from "./commercialPolicy.js";

const QUOTE_TTL_MS = 15 * 60_000;

export class RatePlanNotFoundError extends Error {}
export class AccommodationModelUnavailableError extends Error {}
export class UnitNotEligibleForModelError extends Error {}
export class AccommodationQuoteExpiredError extends Error {}
export class AccommodationQuoteChangedError extends Error {}
export class AccommodationUnitUnavailableError extends Error {}
export class InvalidRatePlanError extends Error {}
export class SettlementCurrencyUnsupportedError extends Error {}

const decimalAmount = (amount: Prisma.Decimal | number | string) => new Prisma.Decimal(amount);

function revisionOf(plan: { id: string; updatedAt: Date; prices: { id: string; updatedAt: Date; amount: Prisma.Decimal; priority: number; daysOfWeek: number; startDate: Date; endDate: Date | null }[] }): string {
  const value = JSON.stringify({
    plan: [plan.id, plan.updatedAt.toISOString()],
    prices: [...plan.prices].sort((a, b) => a.id.localeCompare(b.id)).map((p) => [p.id, p.updatedAt.toISOString(), p.amount.toString(), p.priority, p.daysOfWeek, formatDate(p.startDate), p.endDate ? formatDate(p.endDate) : null]),
  });
  return createHash("sha256").update(value).digest("hex");
}

async function assertModelActive(tx: Prisma.TransactionClient, propertyId: string, model: AccommodationOperatingModel) {
  const effective = await resolveEffectiveModels(tx, propertyId);
  if (!effective.active.includes(model)) throw new AccommodationModelUnavailableError(`${model} is not active at this branch.`);
}

export async function listAccommodationRatePlans(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) => tx.accommodationRatePlan.findMany({
    where: propertyId ? { propertyId } : undefined,
    include: { prices: { orderBy: [{ startDate: "asc" }, { priority: "desc" }] }, roomType: { select: { id: true, name: true } }, room: { select: { id: true, label: true } } },
    orderBy: [{ propertyId: "asc" }, { name: "asc" }],
    take: 500,
  }));
}

export interface CreateAccommodationRatePlanInput {
  tenantId: string;
  propertyId: string;
  model: AccommodationOperatingModel;
  code: string;
  name: string;
  basis: AccommodationRateBasis;
  currency: string;
  roomTypeId?: string;
  roomId?: string;
  validFrom?: Date;
  validTo?: Date;
  minStayNights?: number;
  maxStayNights?: number;
  weeklyRemainderNightlyAmount?: string;
  cancellationTerms?: Prisma.InputJsonValue;
  actorStaffId?: string;
}

export async function createAccommodationRatePlan(input: CreateAccommodationRatePlanInput) {
  if (input.model === "RESIDENTIAL_RENTAL") throw new InvalidRatePlanError("Residential rent belongs to the A5 tenancy ledger and cannot use hospitality rate plans.");
  if (Boolean(input.roomTypeId) === Boolean(input.roomId)) throw new InvalidRatePlanError("Choose exactly one room type or unit for this rate plan.");
  if (!isIsoCurrency(input.currency.toUpperCase())) throw new InvalidRatePlanError("Choose a valid ISO 4217 three-letter currency code.");
  if (input.validFrom && input.validTo && toUtcDateOnly(input.validTo) <= toUtcDateOnly(input.validFrom)) throw new InvalidRatePlanError("The rate plan end date must be after its start date.");
  return withTenant(input.tenantId, async (tx) => {
    await assertModelActive(tx, input.propertyId, input.model);
    if (input.roomTypeId) {
      const type = await tx.roomType.findFirst({ where: { id: input.roomTypeId, propertyId: input.propertyId }, select: { id: true } });
      if (!type) throw new InvalidRatePlanError("That room type does not belong to the selected branch.");
    }
    if (input.roomId) {
      const unit = await tx.room.findFirst({ where: { id: input.roomId, propertyId: input.propertyId }, select: { id: true } });
      if (!unit) throw new InvalidRatePlanError("That unit does not belong to the selected branch.");
      const eligibility = await loadEligibility(tx, [unit.id]);
      const active = new Set((await resolveEffectiveModels(tx, input.propertyId)).active);
      if (!eligibleModelsOn(eligibility.get(unit.id)!, input.validFrom ?? new Date(), active).includes(input.model)) {
        throw new UnitNotEligibleForModelError("This unit is not eligible for the selected operating model on the plan start date.");
      }
    }
    const plan = await tx.accommodationRatePlan.create({
      data: {
        tenantId: input.tenantId,
        propertyId: input.propertyId,
        model: input.model,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        basis: input.basis,
        currency: input.currency.toUpperCase(),
        roomTypeId: input.roomTypeId,
        roomId: input.roomId,
        validFrom: input.validFrom ? toUtcDateOnly(input.validFrom) : null,
        validTo: input.validTo ? toUtcDateOnly(input.validTo) : null,
        minStayNights: input.minStayNights,
        maxStayNights: input.maxStayNights,
        weeklyRemainderNightlyAmount: input.weeklyRemainderNightlyAmount === undefined ? undefined : decimalAmount(input.weeklyRemainderNightlyAmount),
        cancellationTerms: input.cancellationTerms,
        createdByStaffId: input.actorStaffId,
        updatedByStaffId: input.actorStaffId,
      },
    });
    await recordAuditEvent(tx, input.tenantId, { action: "accommodation.rate_plan.created", resourceType: "rate_plan", resourceId: plan.id, propertyId: input.propertyId, businessUnitId: "accommodation", metadata: { code: plan.code, model: plan.model, basis: plan.basis } });
    return plan;
  });
}

export async function addAccommodationRatePrice(input: {
  tenantId: string; propertyId: string; ratePlanId: string; startDate: Date; endDate?: Date;
  daysOfWeek: number; amount: string; priority: number; actorStaffId?: string;
}) {
  const startDate = toUtcDateOnly(input.startDate);
  const endDate = input.endDate ? toUtcDateOnly(input.endDate) : null;
  if (endDate && endDate <= startDate) throw new InvalidRatePlanError("A rate rule's end date must be after its start date.");
  return withTenant(input.tenantId, async (tx) => {
    const plan = await tx.accommodationRatePlan.findFirst({ where: { id: input.ratePlanId, propertyId: input.propertyId }, select: { id: true, status: true } });
    if (!plan) throw new RatePlanNotFoundError("Rate plan not found.");
    if (plan.status === AccommodationRatePlanStatus.ARCHIVED) throw new InvalidRatePlanError("Archived rate plans cannot be changed.");
    const price = await tx.accommodationRatePrice.create({
      data: { tenantId: input.tenantId, propertyId: input.propertyId, ratePlanId: plan.id, startDate, endDate, daysOfWeek: input.daysOfWeek, amount: decimalAmount(input.amount), priority: input.priority },
    });
    await tx.accommodationRatePlan.update({ where: { id: plan.id }, data: { updatedByStaffId: input.actorStaffId } });
    await recordAuditEvent(tx, input.tenantId, { action: "accommodation.rate_price.changed", resourceType: "rate_price", resourceId: price.id, propertyId: input.propertyId, businessUnitId: "accommodation", metadata: { ratePlanId: plan.id, startDate: formatDate(startDate), endDate: endDate ? formatDate(endDate) : null, daysOfWeek: input.daysOfWeek, priority: input.priority, amount: price.amount.toString() } });
    return price;
  });
}

export async function updateAccommodationRatePlan(input: {
  tenantId: string; propertyId: string; id: string; actorStaffId?: string;
  name?: string; validFrom?: Date | null; validTo?: Date | null; minStayNights?: number | null;
  maxStayNights?: number | null; weeklyRemainderNightlyAmount?: string | null; cancellationTerms?: Prisma.InputJsonValue | null;
}) {
  return withTenant(input.tenantId, async (tx) => {
    const plan = await tx.accommodationRatePlan.findFirst({ where: { id: input.id, propertyId: input.propertyId } });
    if (!plan) throw new RatePlanNotFoundError("Rate plan not found.");
    if (plan.status === AccommodationRatePlanStatus.ARCHIVED) throw new InvalidRatePlanError("Archived rate plans cannot be changed.");
    const validFrom = input.validFrom === undefined ? plan.validFrom : input.validFrom ? toUtcDateOnly(input.validFrom) : null;
    const validTo = input.validTo === undefined ? plan.validTo : input.validTo ? toUtcDateOnly(input.validTo) : null;
    const minStayNights = input.minStayNights === undefined ? plan.minStayNights : input.minStayNights;
    const maxStayNights = input.maxStayNights === undefined ? plan.maxStayNights : input.maxStayNights;
    if (validFrom && validTo && validTo <= validFrom) throw new InvalidRatePlanError("The rate plan end date must be after its start date.");
    if (minStayNights !== null && maxStayNights !== null && maxStayNights < minStayNights) throw new InvalidRatePlanError("Maximum stay cannot be shorter than minimum stay.");
    const updated = await tx.accommodationRatePlan.update({ where: { id: input.id }, data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}), validFrom, validTo, minStayNights, maxStayNights,
      ...(input.weeklyRemainderNightlyAmount !== undefined ? { weeklyRemainderNightlyAmount: input.weeklyRemainderNightlyAmount === null ? null : decimalAmount(input.weeklyRemainderNightlyAmount) } : {}),
      ...(input.cancellationTerms !== undefined ? { cancellationTerms: input.cancellationTerms === null ? Prisma.DbNull : input.cancellationTerms } : {}), updatedByStaffId: input.actorStaffId,
    } });
    await recordAuditEvent(tx, input.tenantId, { action: "accommodation.rate_plan.updated", resourceType: "rate_plan", resourceId: input.id, propertyId: input.propertyId, businessUnitId: "accommodation", changes: [{ field: "plan", from: { name: plan.name, validFrom: plan.validFrom && formatDate(plan.validFrom), validTo: plan.validTo && formatDate(plan.validTo), minStayNights: plan.minStayNights, maxStayNights: plan.maxStayNights }, to: { name: updated.name, validFrom: updated.validFrom && formatDate(updated.validFrom), validTo: updated.validTo && formatDate(updated.validTo), minStayNights: updated.minStayNights, maxStayNights: updated.maxStayNights } }] });
    return updated;
  });
}

export async function updateAccommodationRatePrice(input: {
  tenantId: string; propertyId: string; ratePlanId: string; priceId: string; actorStaffId?: string;
  startDate?: Date; endDate?: Date | null; daysOfWeek?: number; amount?: string; priority?: number;
}) {
  return withTenant(input.tenantId, async (tx) => {
    const plan = await tx.accommodationRatePlan.findFirst({ where: { id: input.ratePlanId, propertyId: input.propertyId } });
    if (!plan) throw new RatePlanNotFoundError("Rate plan not found.");
    if (plan.status === AccommodationRatePlanStatus.ARCHIVED) throw new InvalidRatePlanError("Archived rate plans cannot be changed.");
    const price = await tx.accommodationRatePrice.findFirst({ where: { id: input.priceId, ratePlanId: plan.id, propertyId: input.propertyId } });
    if (!price) throw new RatePlanNotFoundError("Rate rule not found.");
    const startDate = input.startDate ? toUtcDateOnly(input.startDate) : price.startDate;
    const endDate = input.endDate === undefined ? price.endDate : input.endDate ? toUtcDateOnly(input.endDate) : null;
    if (endDate && endDate <= startDate) throw new InvalidRatePlanError("A rate rule's end date must be after its start date.");
    const updated = await tx.accommodationRatePrice.update({ where: { id: price.id }, data: {
      startDate, endDate, ...(input.daysOfWeek !== undefined ? { daysOfWeek: input.daysOfWeek } : {}),
      ...(input.amount !== undefined ? { amount: decimalAmount(input.amount) } : {}), ...(input.priority !== undefined ? { priority: input.priority } : {}),
    } });
    await tx.accommodationRatePlan.update({ where: { id: plan.id }, data: { updatedByStaffId: input.actorStaffId } });
    await recordAuditEvent(tx, input.tenantId, { action: "accommodation.rate_price.changed", resourceType: "rate_price", resourceId: price.id, propertyId: input.propertyId, businessUnitId: "accommodation", changes: [{ field: "rate", from: { amount: price.amount.toString(), startDate: formatDate(price.startDate), endDate: price.endDate && formatDate(price.endDate), daysOfWeek: price.daysOfWeek, priority: price.priority }, to: { amount: updated.amount.toString(), startDate: formatDate(updated.startDate), endDate: updated.endDate && formatDate(updated.endDate), daysOfWeek: updated.daysOfWeek, priority: updated.priority } }] });
    return updated;
  });
}

export async function deleteAccommodationRatePrice(tenantId: string, propertyId: string, ratePlanId: string, priceId: string) {
  return withTenant(tenantId, async (tx) => {
    const plan = await tx.accommodationRatePlan.findFirst({ where: { id: ratePlanId, propertyId } });
    if (!plan) throw new RatePlanNotFoundError("Rate plan not found.");
    if (plan.status === AccommodationRatePlanStatus.ARCHIVED) throw new InvalidRatePlanError("Archived rate plans cannot be changed.");
    const price = await tx.accommodationRatePrice.findFirst({ where: { id: priceId, ratePlanId, propertyId } });
    if (!price) throw new RatePlanNotFoundError("Rate rule not found.");
    await tx.accommodationRatePrice.delete({ where: { id: price.id } });
    await tx.accommodationRatePlan.update({ where: { id: plan.id }, data: { updatedByStaffId: plan.updatedByStaffId } });
    await recordAuditEvent(tx, tenantId, { action: "accommodation.rate_price.changed", resourceType: "rate_price", resourceId: price.id, propertyId, businessUnitId: "accommodation", changes: [{ field: "deleted", from: false, to: true }], metadata: { ratePlanId } });
  });
}

export async function setAccommodationRatePlanStatus(tenantId: string, propertyId: string, id: string, status: AccommodationRatePlanStatus, actorStaffId?: string) {
  return withTenant(tenantId, async (tx) => {
    const plan = await tx.accommodationRatePlan.findFirst({ where: { id, propertyId }, include: { prices: true } });
    if (!plan) throw new RatePlanNotFoundError("Rate plan not found.");
    if (status === AccommodationRatePlanStatus.ACTIVE) {
      await assertModelActive(tx, propertyId, plan.model);
      if (plan.prices.length === 0) throw new InvalidRatePlanError("Add at least one dated price before activating this rate plan.");
    }
    const updated = await tx.accommodationRatePlan.update({ where: { id }, data: { status, updatedByStaffId: actorStaffId } });
    await recordAuditEvent(tx, tenantId, { action: status === "ACTIVE" ? "accommodation.rate_plan.activated" : status === "ARCHIVED" ? "accommodation.rate_plan.archived" : "accommodation.rate_plan.updated", resourceType: "rate_plan", resourceId: id, propertyId, businessUnitId: "accommodation", changes: [{ field: "status", from: plan.status, to: status }] });
    return updated;
  });
}

export async function createAccommodationQuote(input: {
  tenantId: string; propertyId: string; roomId: string; operatingModel: AccommodationOperatingModel;
  ratePlanId: string; checkIn: Date; checkOut: Date; discountCode?: string; feeCodes?: string[]; actorStaffId?: string; agreed?: AgreedPricing;
}) {
  if (input.operatingModel === "RESIDENTIAL_RENTAL") throw new InvalidRatePlanError("Residential rental pricing is not a hospitality quote. Use the A5 tenancy workflow.");
  const stay = assertValidStayDates(input.checkIn, input.checkOut);
  const available = await getUnitAvailability({ tenantId: input.tenantId, propertyId: input.propertyId, roomIds: [input.roomId], model: input.operatingModel, from: stay.checkIn, to: stay.checkOut, sellableOnly: true });
  if (!available[0]?.available) throw new AccommodationUnitUnavailableError("This unit is not available and eligible for the selected model for the full stay.");

  return withTenant(input.tenantId, async (tx) => {
    await assertModelActive(tx, input.propertyId, input.operatingModel);
    const unit = await tx.room.findFirst({ where: { id: input.roomId, propertyId: input.propertyId }, select: { id: true, roomTypeId: true } });
    if (!unit) throw new RatePlanNotFoundError("Unit not found in this branch.");
    const plan = await tx.accommodationRatePlan.findFirst({
      where: { id: input.ratePlanId, propertyId: input.propertyId, model: input.operatingModel, status: AccommodationRatePlanStatus.ACTIVE,
        AND: [{ OR: [{ roomId: unit.id }, { roomTypeId: unit.roomTypeId }] }, { OR: [{ validFrom: null }, { validFrom: { lte: stay.checkIn } }] }, { OR: [{ validTo: null }, { validTo: { gte: stay.checkOut } }] }] },
      include: { prices: { orderBy: [{ priority: "desc" }, { startDate: "asc" }] } },
    });
    if (!plan) throw new RatePlanNotFoundError("No active rate plan matches this unit, model and stay dates.");
    const eligibility = (await loadEligibility(tx, [unit.id])).get(unit.id)!;
    const active = new Set((await resolveEffectiveModels(tx, input.propertyId)).active);
    for (let night = stay.checkIn; night < stay.checkOut; night = addDays(night, 1)) {
      if (!eligibleModelsOn(eligibility, night, active).includes(input.operatingModel)) throw new UnitNotEligibleForModelError(`This unit is not eligible for ${input.operatingModel} on ${formatDate(night)}.`);
    }
    let priced: AccommodationPriceBreakdown;
    let agreedSnapshot: AgreedPricingSnapshot | null = null;
    if (input.agreed?.kind === "FLAT_TOTAL") {
      // The agreed amount replaces the rate card for these dates, so the rate card does not have to cover them. When it can price them it is kept as a reference.
      const amount = new Prisma.Decimal(input.agreed.amount);
      if (amount.lessThanOrEqualTo(0)) throw new AccommodationPricingError("NEGOTIATION_INVALID", "The agreed price must be above 0.");
      let reference: Prisma.Decimal | null = null;
      try { reference = priceAccommodationStay({ plan, rules: plan.prices, checkIn: stay.checkIn, checkOut: stay.checkOut }).subtotal; } catch { reference = null; }
      ({ priced, snapshot: agreedSnapshot } = applyAgreedPricing(flatTotalBreakdown({ plan, checkIn: stay.checkIn, checkOut: stay.checkOut, amount }), input.agreed, reference));
    } else {
      priced = priceAccommodationStay({ plan, rules: plan.prices, checkIn: stay.checkIn, checkOut: stay.checkOut });
      if (input.agreed) ({ priced, snapshot: agreedSnapshot } = applyAgreedPricing(priced, input.agreed, priced.subtotal));
    }
    const policy = await tx.accommodationCommercialPolicy.findFirst({ where: {
      propertyId: input.propertyId, status: "ACTIVE",
      OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: stay.checkIn } }],
      AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: stay.checkOut } }] }],
    }, orderBy: { version: "desc" } });
    const overlappingPolicy = policy ?? await tx.accommodationCommercialPolicy.findFirst({ where: {
      propertyId: input.propertyId, status: "ACTIVE",
      OR: [{ effectiveFrom: null }, { effectiveFrom: { lt: stay.checkOut } }],
      AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gt: stay.checkIn } }] }],
    } });
    if (!policy && overlappingPolicy) throw new InvalidRatePlanError("The stay crosses a commercial policy boundary. Split the stay or align policy effective dates before quoting.");
    const rulesResult = commercialPolicyRulesSchema.safeParse(policy?.rules ?? { calculationOrder: "DISCOUNT_FEE_TAX", rounding: "HALF_UP_2DP", taxes: [], fees: [], discounts: [], cancellation: null, bookingDeposit: null });
    if (!rulesResult.success) throw new InvalidRatePlanError("The active commercial policy is invalid. Correct its policy version before quoting.");
    if (policy?.currencyCodes.length && !policy.currencyCodes.includes(plan.currency)) throw new InvalidRatePlanError(`The active commercial policy does not allow ${plan.currency} pricing.`);
    const commercial = applyCommercialPolicy({ accommodation: priced.subtotal, nights: priced.nights, rules: rulesResult.data, discountCode: input.discountCode, feeCodes: input.feeCodes });
    const roomBreakdown = priced.lines.map((line) => ({ kind: line.kind, basis: line.basis, description: line.description, serviceDate: line.serviceDate ? formatDate(line.serviceDate) : null, periodStart: formatDate(line.startDate), periodEnd: formatDate(line.endDate), amount: line.amount.toFixed(2), ratePriceId: line.ratePriceId }));
    const commercialBreakdown = commercial.lines.map((line) => ({
      kind: line.kind,
      basis: plan.basis,
      description: line.kind === "TAX"
        ? `${line.description} (${rulesResult.data.taxes.find((tax) => tax.code === line.code)?.treatment.toLowerCase() ?? "configured"})`
        : line.description,
      serviceDate: null,
      periodStart: formatDate(stay.checkIn),
      periodEnd: formatDate(stay.checkOut),
      amount: line.amount.toFixed(2),
      ratePriceId: null,
      code: line.code,
    }));
    const allBreakdown = [...roomBreakdown, ...commercialBreakdown];
    const chargeableBreakdown = allBreakdown.filter((line) => line.kind === "ROOM" || line.kind === "FEE");
    const grossChargeable = priced.subtotal.plus(commercial.feeTotal);
    if (commercial.taxIncluded.greaterThan(0) && grossChargeable.greaterThan(0)) {
      const netChargeable = grossChargeable.minus(commercial.taxIncluded);
      let allocated = new Prisma.Decimal(0);
      for (let i = 0; i < chargeableBreakdown.length; i += 1) {
        const original = new Prisma.Decimal(chargeableBreakdown[i].amount);
        const adjusted = i === chargeableBreakdown.length - 1
          ? netChargeable.minus(allocated)
          : original.times(netChargeable).div(grossChargeable).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        chargeableBreakdown[i].amount = adjusted.toFixed(2);
        allocated = allocated.plus(adjusted);
      }
    }
    const expiresAt = new Date(Date.now() + QUOTE_TTL_MS);
    const rateRevision = revisionOf(plan);
    const quote = await tx.accommodationQuote.create({
      data: {
        tenantId: input.tenantId, propertyId: input.propertyId, roomId: unit.id, operatingModel: input.operatingModel, ratePlanId: plan.id, commercialPolicyId: policy?.id,
        checkIn: stay.checkIn, checkOut: stay.checkOut, currency: plan.currency,
        accommodationTotal: priced.subtotal, discountTotal: commercial.discountTotal, feeTotal: commercial.feeTotal, taxTotal: commercial.taxTotal, taxAddedToTotal: commercial.taxAddedToTotal, total: commercial.total, requiredDeposit: commercial.requiredDeposit,
        rateBreakdown: allBreakdown,
        policySnapshot: { quoteValidityMinutes: 15, commercialPolicyId: policy?.id ?? null, commercialPolicyVersion: policy?.version ?? null, currencyCodes: policy?.currencyCodes ?? [plan.currency], rules: rulesResult.data, cancellationTerms: rulesResult.data.cancellation ?? plan.cancellationTerms ?? null, calculationOrder: rulesResult.data.calculationOrder, rounding: rulesResult.data.rounding, settlementSupported: plan.currency === "KES", requiredDeposit: commercial.requiredDeposit.toFixed(2), taxAddedToTotal: commercial.taxAddedToTotal.toFixed(2), taxIncluded: commercial.taxIncluded.toFixed(2), agreedPricing: agreedSnapshot ? { ...agreedSnapshot } : null },
        rateRevision, expiresAt, createdByStaffId: input.actorStaffId,
      },
    });
    await recordAuditEvent(tx, input.tenantId, { action: "accommodation.quote.created", resourceType: "accommodation_quote", resourceId: quote.id, propertyId: input.propertyId, businessUnitId: "accommodation", metadata: { roomId: unit.id, ratePlanId: plan.id, checkIn: formatDate(stay.checkIn), checkOut: formatDate(stay.checkOut), total: quote.total.toString(), currency: quote.currency, expiresAt: expiresAt.toISOString(), ...(agreedSnapshot ? { agreedPricing: agreedSnapshot } : {}) } });
    if (agreedSnapshot) await recordAuditEvent(tx, input.tenantId, { action: "accommodation.quote.agreed_price", resourceType: "accommodation_quote", resourceId: quote.id, propertyId: input.propertyId, businessUnitId: "accommodation", metadata: { kind: agreedSnapshot.kind, reason: agreedSnapshot.reason, rateCardSubtotal: agreedSnapshot.rateCardSubtotal, agreedSubtotal: agreedSnapshot.agreedSubtotal, actorStaffId: input.actorStaffId ?? null } });
    return quote;
  });
}

export async function listPublicAccommodationRatePlans(input: {
  tenantId: string; propertyId: string; roomTypeId: string; checkIn: Date; checkOut: Date;
}) {
  const stay = assertValidStayDates(input.checkIn, input.checkOut);
  return withTenant(input.tenantId, async (tx) => {
    const type = await tx.roomType.findFirst({ where: { id: input.roomTypeId, propertyId: input.propertyId }, select: { id: true } });
    if (!type) throw new RatePlanNotFoundError("Unit type not found in this branch.");
    const models = await resolveEffectiveModels(tx, input.propertyId);
    const policy = await tx.accommodationCommercialPolicy.findFirst({ where: {
      propertyId: input.propertyId, status: "ACTIVE",
      OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: stay.checkIn } }],
      AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: stay.checkOut } }] }],
    }, orderBy: { version: "desc" } });
    const policyRules = commercialPolicyRulesSchema.safeParse(policy?.rules ?? {
      calculationOrder: "DISCOUNT_FEE_TAX", rounding: "HALF_UP_2DP", taxes: [], fees: [], discounts: [], cancellation: null, bookingDeposit: null,
    });
    if (!policyRules.success) throw new InvalidRatePlanError("The active commercial policy is invalid. Correct its policy version before booking.");
    const roomIds = (await tx.room.findMany({ where: { propertyId: input.propertyId, roomTypeId: type.id, isSellable: true }, select: { id: true } })).map((row) => row.id);
    if (!roomIds.length) return [];
    const plans = await tx.accommodationRatePlan.findMany({ where: {
      propertyId: input.propertyId, status: AccommodationRatePlanStatus.ACTIVE, model: { in: models.active.filter((model) => model !== "RESIDENTIAL_RENTAL") },
      AND: [{ OR: [{ roomTypeId: type.id }, { roomId: { in: roomIds } }] }, { OR: [{ validFrom: null }, { validFrom: { lte: stay.checkIn } }] }, { OR: [{ validTo: null }, { validTo: { gte: stay.checkOut } }] }],
    }, select: { id: true, code: true, name: true, model: true, basis: true, currency: true, roomTypeId: true, roomId: true, minStayNights: true, maxStayNights: true, prices: { select: { id: true, startDate: true, endDate: true, daysOfWeek: true, priority: true, amount: true } } } });
    const results = [];
    for (const plan of plans) {
      if (policy?.currencyCodes.length && !policy.currencyCodes.includes(plan.currency)) continue;
      const nights = (stay.checkOut.getTime() - stay.checkIn.getTime()) / 86_400_000;
      if ((plan.minStayNights !== null && nights < plan.minStayNights) || (plan.maxStayNights !== null && nights > plan.maxStayNights)) continue;
      const candidates = plan.roomId ? [plan.roomId] : roomIds;
      for (const roomId of candidates) {
        const available = await getUnitAvailability({ tenantId: input.tenantId, propertyId: input.propertyId, roomIds: [roomId], model: plan.model, from: stay.checkIn, to: stay.checkOut, sellableOnly: true });
        if (!available[0]?.available) continue;
        try { priceAccommodationStay({ plan: plan as never, rules: plan.prices as never, checkIn: stay.checkIn, checkOut: stay.checkOut }); }
        catch { continue; }
        results.push({
          id: plan.id, code: plan.code, name: plan.name, model: plan.model, basis: plan.basis, currency: plan.currency,
          minStayNights: plan.minStayNights, maxStayNights: plan.maxStayNights,
          optionalFees: policyRules.data.fees.filter((fee) => !fee.required).map(({ code, name, kind, value, taxable }) => ({ code, name, kind, value, taxable })),
          cancellationSummary: policyRules.data.cancellation?.summary ?? null,
          depositRequired: Boolean(policyRules.data.bookingDeposit?.required),
        });
        break;
      }
    }
    return results;
  });
}

export async function createPublicAccommodationQuote(input: {
  tenantId: string; propertyId: string; roomTypeId: string; ratePlanId: string; checkIn: Date; checkOut: Date; discountCode?: string; feeCodes?: string[];
}) {
  const plan = await withTenant(input.tenantId, (tx) => tx.accommodationRatePlan.findFirst({ where: { id: input.ratePlanId, propertyId: input.propertyId, status: AccommodationRatePlanStatus.ACTIVE } }));
  if (!plan || plan.model === "RESIDENTIAL_RENTAL") throw new RatePlanNotFoundError("Public accommodation rate plan not found.");
  const type = await withTenant(input.tenantId, (tx) => tx.roomType.findFirst({ where: { id: input.roomTypeId, propertyId: input.propertyId }, select: { id: true } }));
  if (!type) throw new RatePlanNotFoundError("Unit type not found in this branch.");
  const targetRooms = await withTenant(input.tenantId, (tx) => tx.room.findMany({ where: { propertyId: input.propertyId, roomTypeId: type.id, isSellable: true, ...(plan.roomId ? { id: plan.roomId } : {}) }, select: { id: true }, orderBy: { label: "asc" } }));
  if (plan.roomTypeId !== type.id && !targetRooms.some((room) => room.id === plan.roomId)) throw new RatePlanNotFoundError("Rate plan does not match the selected unit type.");
  for (const room of targetRooms) {
    try { return await createAccommodationQuote({ ...input, roomId: room.id, operatingModel: plan.model }); }
    catch (error) { if (error instanceof AccommodationUnitUnavailableError || error instanceof UnitNotEligibleForModelError) continue; throw error; }
  }
  throw new AccommodationUnitUnavailableError("No unit is available for this model and rate plan for the selected dates.");
}

export async function acceptAccommodationQuote(input: {
  tenantId: string; propertyId: string; quoteId: string; guest: { name: string; email: string; phone?: string };
}) {
  const head = await withTenant(input.tenantId, (tx) => tx.accommodationQuote.findFirst({ where: { id: input.quoteId, propertyId: input.propertyId }, select: { id: true, roomId: true } }));
  if (!head) throw new RatePlanNotFoundError("Quote not found.");
  return withRoomLock(head.roomId, () => withTenant(input.tenantId, async (tx) => {
    const family = await lockUnitFamily(tx, head.roomId);
    const quote = await tx.accommodationQuote.findFirst({ where: { id: head.id, propertyId: input.propertyId }, include: { ratePlan: { include: { prices: true } } } });
    if (!quote) throw new RatePlanNotFoundError("Quote not found.");
    if (quote.usedAt || quote.reservationId) {
      const existing = quote.reservationId ? await tx.reservation.findFirst({ where: { id: quote.reservationId, propertyId: input.propertyId }, include: { guest: true, room: true } }) : null;
      if (existing) return { reservation: existing, created: false };
      throw new AccommodationQuoteChangedError("This quote has already been used.");
    }
    if (quote.expiresAt <= new Date()) throw new AccommodationQuoteExpiredError("This quote has expired. Request a fresh quote.");
    if (quote.commercialPolicyId) {
      const policy = await tx.accommodationCommercialPolicy.findFirst({ where: { id: quote.commercialPolicyId, propertyId: quote.propertyId, status: "ACTIVE" } });
      if (!policy) throw new AccommodationQuoteChangedError("The commercial policy changed after this quote was issued. Request a fresh quote.");
    }
    if (quote.ratePlan.status !== AccommodationRatePlanStatus.ACTIVE || revisionOf(quote.ratePlan) !== quote.rateRevision) throw new AccommodationQuoteChangedError("The rate plan changed after this quote was issued. Request a fresh quote.");
    if (quote.currency !== "KES") throw new SettlementCurrencyUnsupportedError(`Reservations in ${quote.currency} cannot yet be confirmed because the folio and reporting ledger settle in KES. The rate plan can be saved and quoted, but settlement support is not configured.`);
    if (quote.requiredDeposit.greaterThan(0)) throw new SettlementCurrencyUnsupportedError("This policy requires a booking deposit, but deposit collection is not yet connected to the booking hold and payment state machine. The quote is saved; confirmation is blocked safely.");
    await assertModelActive(tx, quote.propertyId, quote.operatingModel);
    const unit = await tx.room.findFirst({ where: { id: quote.roomId, propertyId: quote.propertyId }, select: { isSellable: true, status: true, roomTypeId: true } });
    if (!unit || !unit.isSellable || unit.status === "OUT_OF_ORDER" || unit.status === "OUT_OF_SERVICE") throw new AccommodationUnitUnavailableError("This unit is no longer sellable.");
    const eligibility = (await loadEligibility(tx, [quote.roomId])).get(quote.roomId)!;
    const active = new Set((await resolveEffectiveModels(tx, quote.propertyId)).active);
    for (let night = quote.checkIn; night < quote.checkOut; night = addDays(night, 1)) {
      if (!eligibleModelsOn(eligibility, night, active).includes(quote.operatingModel)) throw new UnitNotEligibleForModelError("This unit is no longer eligible for the quote's operating model.");
    }
    await tx.inventoryHold.updateMany({ where: { roomId: { in: family.familyIds }, status: "ACTIVE", expiresAt: { lte: new Date() } }, data: { status: "EXPIRED", releasedAt: new Date() } });
    const occupancy = await tx.unitOccupancy.findMany({ where: { roomId: { in: family.familyIds }, blocking: true, startDate: { lt: quote.checkOut }, OR: [{ endDate: null }, { endDate: { gt: quote.checkIn } }] }, select: { roomId: true, sourceType: true, sourceId: true } });
    if (occupancy.length > 0) throw new AccommodationUnitUnavailableError("This unit has a conflicting reservation, hold or block. Request a fresh quote.");

    const reservation = await createReservationInTx(tx, { tenantId: input.tenantId, propertyId: quote.propertyId, roomId: quote.roomId, guest: input.guest, checkIn: quote.checkIn, checkOut: quote.checkOut, source: "DIRECT", operatingModel: quote.operatingModel, ratePlanId: quote.ratePlanId });
    const rateLines = (quote.rateBreakdown as Array<{ kind: string; basis: AccommodationRateBasis; description: string; serviceDate: string | null; periodStart: string; periodEnd: string; amount: string }>).map((line) => ({
      tenantId: input.tenantId, propertyId: quote.propertyId, reservationId: reservation.id, quoteId: quote.id, ratePlanId: quote.ratePlanId,
      kind: line.kind as AccommodationRateLineKind, basis: line.basis, description: line.description, serviceDate: line.serviceDate ? new Date(`${line.serviceDate}T00:00:00.000Z`) : null,
      periodStart: new Date(`${line.periodStart}T00:00:00.000Z`), periodEnd: new Date(`${line.periodEnd}T00:00:00.000Z`), amount: decimalAmount(line.amount), currency: quote.currency,
    }));
    await tx.reservation.update({ where: { id: reservation.id }, data: { operatingModel: quote.operatingModel, ratePlanId: quote.ratePlanId } });
    await tx.accommodationQuote.update({ where: { id: quote.id }, data: { usedAt: new Date(), reservationId: reservation.id } });
    await tx.accommodationReservationRateLine.createMany({ data: rateLines });
    await recordAuditEvent(tx, input.tenantId, { action: "reservation.pricing.accepted", resourceType: "accommodation_quote", resourceId: quote.id, propertyId: quote.propertyId, businessUnitId: "accommodation", metadata: { reservationId: reservation.id, operatingModel: quote.operatingModel, ratePlanId: quote.ratePlanId, total: quote.total.toString(), currency: quote.currency } });
    return { reservation: { ...reservation, operatingModel: quote.operatingModel, ratePlanId: quote.ratePlanId, accommodationRateLines: rateLines }, created: true };
  }));
}
