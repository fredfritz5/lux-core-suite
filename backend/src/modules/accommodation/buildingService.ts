import { Prisma, type Building } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { recordAuditEvent, summarizeChanges, type FieldTreatment } from "../../shared/audit/auditLog.js";
import { findFutureCommitments, type FutureCommitment } from "./commitments.js";
import { formatDate } from "./stayDates.js";

// P2 Package 1 (A2) — optional physical buildings/blocks under a property.
// A building belongs to exactly one property (immutable — database trigger
// buildings_immutable_owner), so property-scoped authorization covers it.

export interface BuildingInput {
  name?: string;
  code?: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  country?: string | null;
  postalCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accessInstructions?: string | null;
}

export class BuildingCodeTakenError extends Error {
  constructor(code: string) {
    super(`A building with code "${code}" already exists at this property.`);
  }
}

export class BuildingHasCommitmentsError extends Error {
  constructor(public readonly commitments: FutureCommitment[]) {
    const first = commitments[0];
    super(
      `This building has ${commitments.length} future commitment(s) on its units` +
        (first ? ` (first from ${formatDate(first.startDate)})` : "") +
        ". It can't be deactivated until they are completed, cancelled or moved.",
    );
  }
}

const BUILDING_AUDIT_FIELDS: Record<string, FieldTreatment> = {
  name: "plain",
  code: "plain",
  addressLine1: "plain",
  addressLine2: "plain",
  city: "plain",
  region: "plain",
  country: "plain",
  postalCode: "plain",
  latitude: "plain",
  longitude: "plain",
  accessInstructions: "redact",
  status: "plain",
};

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function normalise(input: BuildingInput): Prisma.BuildingUncheckedUpdateInput {
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === undefined) continue;
    data[key] = typeof value === "string" ? value.trim() : value;
  }
  if (typeof data.code === "string") data.code = (data.code as string).toUpperCase();
  if (typeof data.country === "string") data.country = (data.country as string).toUpperCase();
  return data as Prisma.BuildingUncheckedUpdateInput;
}

export function presentBuilding(building: Building & { _count?: { rooms: number } }, canSeeAccess: boolean) {
  return {
    ...building,
    hasAccessInstructions: Boolean(building.accessInstructions),
    accessInstructions: canSeeAccess ? building.accessInstructions : null,
  };
}

export async function listBuildings(tenantId: string, propertyId: string | undefined) {
  return withTenant(tenantId, (tx) =>
    tx.building.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { _count: { select: { rooms: true } } },
      orderBy: [{ status: "asc" }, { code: "asc" }],
    }),
  );
}

export async function createBuilding(tenantId: string, propertyId: string, input: BuildingInput & { name: string; code: string }) {
  try {
    return await withTenant(tenantId, async (tx) => {
      const data = normalise(input);
      const building = await tx.building.create({ data: { ...(data as Prisma.BuildingUncheckedCreateInput), tenantId, propertyId } });
      await recordAuditEvent(tx, tenantId, {
        action: "building.created",
        resourceType: "building",
        resourceId: building.id,
        propertyId,
        businessUnitId: "accommodation",
        changes: summarizeChanges(null, building as unknown as Record<string, unknown>, BUILDING_AUDIT_FIELDS),
      });
      return building;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new BuildingCodeTakenError(input.code.toUpperCase());
    throw error;
  }
}

export async function updateBuilding(tenantId: string, buildingId: string, contextPropertyId: string | undefined, input: BuildingInput) {
  try {
    return await withTenant(tenantId, async (tx) => {
      const existing = await tx.building.findUniqueOrThrow({ where: { id: buildingId } });
      assertPropertyContextMatch(existing.propertyId, contextPropertyId);
      const data = normalise(input);
      const updated = await tx.building.update({ where: { id: buildingId }, data });
      const changes = summarizeChanges(existing as unknown as Record<string, unknown>, data as Record<string, unknown>, BUILDING_AUDIT_FIELDS);
      if (changes.length > 0) {
        await recordAuditEvent(tx, tenantId, {
          action: "building.updated",
          resourceType: "building",
          resourceId: buildingId,
          propertyId: existing.propertyId,
          businessUnitId: "accommodation",
          changes,
        });
      }
      return updated;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new BuildingCodeTakenError(String(input.code ?? "").toUpperCase());
    throw error;
  }
}

// Deactivation never silently invalidates committed inventory: refused while
// any unit of the building has a commitment that has not ended. Inactive
// buildings keep their units (history intact) but accept no new ones.
export async function setBuildingActive(tenantId: string, buildingId: string, contextPropertyId: string | undefined, active: boolean) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.building.findUniqueOrThrow({ where: { id: buildingId } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const target = active ? "ACTIVE" : "INACTIVE";
    if (existing.status === target) return existing;
    if (!active) {
      const roomIds = (await tx.room.findMany({ where: { buildingId }, select: { id: true } })).map((r) => r.id);
      const commitments = roomIds.length ? await findFutureCommitments(tx, { roomIds }) : [];
      if (commitments.length > 0) throw new BuildingHasCommitmentsError(commitments);
    }
    const updated = await tx.building.update({
      where: { id: buildingId },
      data: { status: target, deactivatedAt: active ? null : new Date() },
    });
    await recordAuditEvent(tx, tenantId, {
      action: active ? "building.reactivated" : "building.deactivated",
      resourceType: "building",
      resourceId: buildingId,
      propertyId: existing.propertyId,
      businessUnitId: "accommodation",
      changes: [{ field: "status", from: existing.status, to: target }],
    });
    return updated;
  });
}
