import type { VehicleStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";

// --- Vehicles ---

export async function listVehicles(tenantId: string, propertyId?: string) {
  const vehicles = await withTenant(tenantId, (tx) =>
    tx.vehicle.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
    }),
  );

  const imageByVehicleId = await listMediaAssetsForLinkedIds(
    tenantId,
    "VEHICLE",
    vehicles.map((v) => v.id),
  );

  return vehicles.map((v) => ({ ...v, imageUrl: imageByVehicleId.get(v.id) ?? null }));
}

export function createVehicle(
  tenantId: string,
  propertyId: string,
  input: { plateNumber: string; make: string; model: string; year?: number; capacity: number; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.vehicle.create({
      data: {
        tenantId,
        propertyId,
        plateNumber: input.plateNumber,
        make: input.make,
        model: input.model,
        year: input.year,
        capacity: input.capacity,
        displayOrder: input.displayOrder ?? 0,
      },
    }),
  );
}

// General details only — status is never part of this input. A
// vehicle's status is a state-machine transition (see
// changeVehicleStatus below), not a field an edit form can set
// directly. Matches gymMemberService.ts's updateMember precedent.
export async function updateVehicle(
  tenantId: string,
  id: string,
  input: { plateNumber?: string; make?: string; model?: string; year?: number; capacity?: number; displayOrder?: number },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.vehicle.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.vehicle.update({ where: { id }, data: input });
  });
}

export async function deleteVehicle(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.vehicle.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.vehicle.delete({ where: { id } });
  });
}

// The explicit state machine the spec calls for — Vehicle is only the
// second model in this codebase with a genuine transition guard
// (GymMember's changeMembershipStatus was the first). Nothing
// automatically drives ASSIGNED/IN_TRIP yet — no dispatch engine exists
// until Phase 2 — every transition here is an explicit admin action.
const ALLOWED_TRANSITIONS: Record<VehicleStatus, VehicleStatus[]> = {
  AVAILABLE: ["ASSIGNED", "MAINTENANCE", "OUT_OF_SERVICE"],
  ASSIGNED: ["IN_TRIP", "AVAILABLE", "MAINTENANCE", "OUT_OF_SERVICE"],
  IN_TRIP: ["AVAILABLE", "MAINTENANCE", "OUT_OF_SERVICE"],
  MAINTENANCE: ["AVAILABLE", "OUT_OF_SERVICE"],
  OUT_OF_SERVICE: ["AVAILABLE", "MAINTENANCE"],
};

export class InvalidVehicleStatusTransitionError extends Error {
  constructor(
    public readonly from: VehicleStatus,
    public readonly to: VehicleStatus,
  ) {
    super(`Cannot change vehicle status from ${from} to ${to}`);
  }
}

export async function changeVehicleStatus(tenantId: string, id: string, status: VehicleStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id }, select: { status: true, propertyId: true } });
    assertPropertyContextMatch(vehicle.propertyId, contextPropertyId);
    if (vehicle.status !== status && !ALLOWED_TRANSITIONS[vehicle.status].includes(status)) {
      throw new InvalidVehicleStatusTransitionError(vehicle.status, status);
    }
    return tx.vehicle.update({ where: { id }, data: { status } });
  });
}

// --- Dashboard ---
// Deliberately no trip/dispatch metrics — no booking engine exists yet
// this phase (matches every prior unit's getDashboardStats).
export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [
      vehicleCount,
      availableVehicleCount,
      driverCount,
      serviceCategoryCount,
      totalServices,
      activeServices,
      locationCount,
    ] = await Promise.all([
      tx.vehicle.count({ where: { tenantId, propertyId } }),
      tx.vehicle.count({ where: { tenantId, propertyId, status: "AVAILABLE" } }),
      tx.driver.count({ where: { tenantId, propertyId } }),
      tx.transferServiceCategory.count({ where: { tenantId, propertyId } }),
      tx.transferService.count({ where: { tenantId, propertyId } }),
      tx.transferService.count({ where: { tenantId, propertyId, isActive: true } }),
      tx.transferLocation.count({ where: { tenantId, propertyId } }),
    ]);

    return {
      vehicleCount,
      availableVehicleCount,
      driverCount,
      serviceCategoryCount,
      totalServices,
      activeServices,
      locationCount,
    };
  });
}
