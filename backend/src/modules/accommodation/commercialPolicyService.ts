import { AccommodationCommercialPolicyStatus, Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";
import { commercialPolicyRulesSchema, isIsoCurrency } from "./commercialPolicy.js";

export class InvalidCommercialPolicyError extends Error {}

export async function listCommercialPolicies(tenantId: string, propertyId: string) {
  return withTenant(tenantId, (tx) => tx.accommodationCommercialPolicy.findMany({
    where: { propertyId }, orderBy: [{ version: "desc" }], take: 100,
  }));
}

export async function createCommercialPolicy(input: {
  tenantId: string; propertyId: string; effectiveFrom?: Date | null; effectiveTo?: Date | null;
  currencyCodes: string[]; rules: unknown; actorStaffId?: string;
}) {
  const parsed = commercialPolicyRulesSchema.safeParse(input.rules);
  if (!parsed.success) throw new InvalidCommercialPolicyError(parsed.error.issues.map((issue) => issue.message).join(" "));
  const currencies = [...new Set(input.currencyCodes.map((currency) => currency.toUpperCase()))];
  if (currencies.some((currency) => !isIsoCurrency(currency))) throw new InvalidCommercialPolicyError("Choose valid three-letter ISO 4217 currency codes.");
  if (input.effectiveFrom && input.effectiveTo && input.effectiveTo <= input.effectiveFrom) throw new InvalidCommercialPolicyError("Policy end date must be after its start date.");
  return withTenant(input.tenantId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('hc:commercial-policy:' || ${input.propertyId}, 0))`;
    const latest = await tx.accommodationCommercialPolicy.aggregate({ where: { propertyId: input.propertyId }, _max: { version: true } });
    const row = await tx.accommodationCommercialPolicy.create({ data: {
      tenantId: input.tenantId, propertyId: input.propertyId, version: (latest._max.version ?? 0) + 1,
      effectiveFrom: input.effectiveFrom, effectiveTo: input.effectiveTo, currencyCodes: currencies,
      rules: parsed.data as unknown as Prisma.InputJsonValue, createdByStaffId: input.actorStaffId,
    } });
    await recordAuditEvent(tx, input.tenantId, { action: "accommodation.commercial_policy.created", resourceType: "commercial_policy", resourceId: row.id, propertyId: input.propertyId, businessUnitId: "accommodation", metadata: { version: row.version, currencyCodes: currencies, effectiveFrom: input.effectiveFrom?.toISOString() ?? null, effectiveTo: input.effectiveTo?.toISOString() ?? null } });
    return row;
  });
}

export async function setCommercialPolicyStatus(input: { tenantId: string; propertyId: string; id: string; status: AccommodationCommercialPolicyStatus }) {
  if (input.status === AccommodationCommercialPolicyStatus.DRAFT) throw new InvalidCommercialPolicyError("A saved policy cannot be returned to draft; create a new version instead.");
  return withTenant(input.tenantId, async (tx) => {
    const policy = await tx.accommodationCommercialPolicy.findFirst({ where: { id: input.id, propertyId: input.propertyId } });
    if (!policy) throw new InvalidCommercialPolicyError("Commercial policy not found in this branch.");
    if (policy.status === AccommodationCommercialPolicyStatus.ARCHIVED) throw new InvalidCommercialPolicyError("Archived policies cannot be changed.");
    if (input.status === AccommodationCommercialPolicyStatus.ACTIVE) {
      const rules = commercialPolicyRulesSchema.safeParse(policy.rules);
      if (!rules.success) throw new InvalidCommercialPolicyError("Policy rules are invalid; create a corrected version.");
      if (rules.data.bookingDeposit?.required && rules.data.bookingDeposit.value === "0") throw new InvalidCommercialPolicyError("A required booking deposit must have a positive value.");
      for (const tax of rules.data.taxes) if (new Prisma.Decimal(tax.percent).greaterThan(100)) throw new InvalidCommercialPolicyError("Tax percentage cannot exceed 100.");
    }
    const updated = await tx.accommodationCommercialPolicy.update({ where: { id: policy.id }, data: { status: input.status } });
    await recordAuditEvent(tx, input.tenantId, { action: input.status === "ACTIVE" ? "accommodation.commercial_policy.activated" : "accommodation.commercial_policy.archived", resourceType: "commercial_policy", resourceId: policy.id, propertyId: input.propertyId, businessUnitId: "accommodation", changes: [{ field: "status", from: policy.status, to: input.status }] });
    return updated;
  });
}
