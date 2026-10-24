import type { AccommodationOperatingModel, Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { MODEL_CATALOG } from "./accommodationModels.js";
import { resolveEffectiveModels } from "./accommodationModelService.js";
import { todayUtcDate } from "./stayDates.js";
import { eligibleModelsOn, loadEligibility } from "./unitService.js";

// UX-2 — honest model readiness.
//
// An Owner can SELECT a model, a branch can have it ENABLED, and a branch can have its units and
// prices CONFIGURED — none of which means the model can run a day of operations. This module is the one
// server-side place that says which stage a model has really reached at a branch, and why not further.
//
//   ENABLED     the model is on for the branch but it still lacks units and/or a price
//   CONFIGURED  units and a price exist, but day-to-day operations for the model are not built yet
//   READY       units, a price, and built operations: the branch can take and run bookings
//
// "READY" is a server fact, derived from data plus the code-level truth in MODEL_OPERATIONS below, never
// from an Owner toggle. Nothing here changes what a transaction is allowed to do; the existing Hotel
// gate, eligibility, quote and occupancy checks remain the enforcement.

export type ModelStage = "ENABLED" | "CONFIGURED" | "READY";
export type ReadinessBlockerCode = "NO_UNITS" | "NO_PRICE" | "OPERATIONS_PENDING";

export interface ReadinessBlocker {
  code: ReadinessBlockerCode;
  text: string;
}

export interface ModelReadiness {
  model: AccommodationOperatingModel;
  label: string;
  stage: ModelStage;
  // Whether day-to-day operations (arrival, stay, billing, departure) exist for this model today.
  operationsAvailable: boolean;
  blockers: ReadinessBlocker[];
}

// The operational truth, kept in code so it can only change when the workflow itself ships.
// Hotel / Lodge runs on the existing front desk, housekeeping and folio flows. The other hospitality
// models have quotes and pricing (A3b) but no stay operations yet (A4); residential rental has no
// tenancy or rent workflows yet (A5/A6).
export const MODEL_OPERATIONS: Record<AccommodationOperatingModel, { available: boolean; pendingText?: string }> = {
  HOTEL_LODGE: { available: true },
  SHORT_STAY_RENTAL: { available: false, pendingText: "Arrival instructions, turnover cleaning and guest messaging are coming in a later update." },
  SERVICED_APARTMENT: { available: false, pendingText: "Scheduled housekeeping, extra services and stay extensions are coming in a later update." },
  EXTENDED_STAY: { available: false, pendingText: "Interim billing, scheduled services and extensions are coming in a later update." },
  RESIDENTIAL_RENTAL: { available: false, pendingText: "Tenancy agreements, rent and deposits are coming in a later update." },
};

export interface ReadinessFacts {
  model: AccommodationOperatingModel;
  // Distinct physical units currently eligible for the model at the branch.
  eligibleUnits: number;
  // Room types with a positive base price (the price Hotel / Lodge sells at today).
  pricedRoomTypes: number;
  // ACTIVE rate plans for this model at the branch.
  activeRatePlans: number;
}

// Pure: facts in, stage and blockers out. No database, no clock.
export function deriveModelReadiness(facts: ReadinessFacts): ModelReadiness {
  const ops = MODEL_OPERATIONS[facts.model];
  const blockers: ReadinessBlocker[] = [];

  if (facts.eligibleUnits === 0) {
    blockers.push({ code: "NO_UNITS", text: "No unit is set up to be rented this way yet." });
  }
  // Hotel / Lodge sells at the room type's base price; every other hospitality model needs an active rate plan.
  const priced = facts.model === "HOTEL_LODGE" ? facts.pricedRoomTypes > 0 : facts.activeRatePlans > 0;
  if (facts.model !== "RESIDENTIAL_RENTAL" && !priced) {
    blockers.push({ code: "NO_PRICE", text: "No price is set for this model yet." });
  }
  if (!ops.available) {
    blockers.push({ code: "OPERATIONS_PENDING", text: ops.pendingText ?? "Day-to-day operations for this model are coming in a later update." });
  }

  const setUp = !blockers.some((b) => b.code === "NO_UNITS" || b.code === "NO_PRICE");
  const stage: ModelStage = blockers.length === 0 ? "READY" : setUp ? "CONFIGURED" : "ENABLED";
  return { model: facts.model, label: MODEL_CATALOG[facts.model].label, stage, operationsAvailable: ops.available, blockers };
}

// The models that are ON for a branch, each with its real stage. Reads only.
export async function getPropertyModelReadiness(tenantId: string, propertyId: string): Promise<{ propertyId: string; models: ModelReadiness[] }> {
  return withTenant(tenantId, (tx) => computeModelReadiness(tx, propertyId));
}

// Same calculation inside a caller's transaction, so other read-only services (the guided setup) can reuse
// it without opening a second one.
export async function computeModelReadiness(tx: Prisma.TransactionClient, propertyId: string): Promise<{ propertyId: string; models: ModelReadiness[] }> {
  {
    const effective = await resolveEffectiveModels(tx, propertyId);
    const active = effective.active as AccommodationOperatingModel[];
    if (active.length === 0) return { propertyId, models: [] };

    const today = todayUtcDate();
    const [rooms, pricedRoomTypes, plans] = await Promise.all([
      tx.room.findMany({ where: { propertyId }, select: { id: true } }),
      tx.roomType.count({ where: { propertyId, basePrice: { gt: 0 } } }),
      tx.accommodationRatePlan.groupBy({ by: ["model"], where: { propertyId, status: "ACTIVE", model: { in: active } }, _count: { _all: true } }),
    ]);

    // Same rule the unit service sells by: a unit that has never had an eligibility row is a Hotel / Lodge unit,
    // so rooms created the ordinary way count without anyone ticking a box.
    const eligibility = await loadEligibility(tx, rooms.map((r) => r.id));
    const activeSet = new Set(active);
    const unitsByModel = new Map<string, Set<string>>();
    for (const [roomId, rows] of eligibility) {
      for (const model of eligibleModelsOn(rows, today, activeSet)) {
        if (!unitsByModel.has(model)) unitsByModel.set(model, new Set());
        unitsByModel.get(model)!.add(roomId);
      }
    }
    const plansByModel = new Map(plans.map((p) => [p.model as string, p._count._all]));

    return {
      propertyId,
      models: active.map((model) =>
        deriveModelReadiness({ model, eligibleUnits: unitsByModel.get(model)?.size ?? 0, pricedRoomTypes, activeRatePlans: plansByModel.get(model) ?? 0 }),
      ),
    };
  }
}
