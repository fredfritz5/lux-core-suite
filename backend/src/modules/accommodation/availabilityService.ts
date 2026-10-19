import type { AccommodationOperatingModel, OccupancyKind, RoomStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { resolveEffectiveModels } from "./accommodationModelService.js";
import { HOSPITALITY_MODELS } from "./accommodationModels.js";
import { eligibleModelsOn, loadEligibility } from "./unitService.js";
import { formatDate, toUtcDateOnly } from "./stayDates.js";

// P2 Package 1 (A3a / INV-04) — availability computed from the SAME source
// the booking constraint enforces: the unified occupancy ledger. A unit is
// available for [from, to) when:
//   - no BLOCKING ledger row overlaps the range on the unit itself (stays of
//     CONFIRMED / CHECKING_IN / CHECKED_IN reservations, ACTIVE holds,
//     ACTIVE blocks, tenancy commitments — and, for a component, any
//     commitment made on its whole composite parent, which the ledger
//     expands onto the component);
//   - for a composite parent, no blocking row overlaps on any component
//     (the parent cannot be sold whole while a part is committed);
//   - an ACTIVE hold whose expiresAt has passed does NOT count: the booking
//     path releases it in the same transaction that claims the unit
//     (hc_occupancy_apply), so showing it as available is accurate;
//   - the unit is not currently OUT_OF_SERVICE or OUT_OF_ORDER. Room.status
//     is a current housekeeping state, not a date range, so such a unit is
//     excluded for every requested range (conservative; planned future
//     unavailability should be recorded as an inventory block instead);
//   - optional filters: sellable units only, eligible for a given model, or
//     eligible for at least one active hospitality model.
// "Available" is therefore never shown for a unit the constraint would
// refuse because of a commitment the service ignored. A concurrent booking
// can still win the race — the commit path re-checks by constraint.

export interface AvailabilityQuery {
  tenantId: string;
  propertyId?: string;
  roomTypeId?: string;
  buildingId?: string;
  roomIds?: string[];
  model?: AccommodationOperatingModel;
  from: Date;
  to: Date;
  sellableOnly?: boolean;
  hospitalityOnly?: boolean;
}

export type UnavailableReason = "COMMITTED" | "OUT_OF_SERVICE" | "OUT_OF_ORDER" | "NOT_SELLABLE" | "NOT_ELIGIBLE";

export interface UnitAvailability {
  roomId: string;
  label: string;
  propertyId: string;
  roomTypeId: string;
  buildingId: string | null;
  parentUnitId: string | null;
  unitKind: string;
  isSellable: boolean;
  status: RoomStatus;
  eligibleModels: AccommodationOperatingModel[];
  available: boolean;
  reasons: UnavailableReason[];
  // Kinds and dates only — never guest data, so this is safe for
  // housekeeping and maintenance views.
  conflicts: { kind: OccupancyKind; startDate: string; endDate: string | null; viaComponent: boolean }[];
}

const STATUS_EXCLUSIONS: Partial<Record<RoomStatus, UnavailableReason>> = {
  OUT_OF_SERVICE: "OUT_OF_SERVICE",
  OUT_OF_ORDER: "OUT_OF_ORDER",
};

export async function getUnitAvailability(q: AvailabilityQuery): Promise<UnitAvailability[]> {
  const from = toUtcDateOnly(q.from);
  const to = toUtcDateOnly(q.to);
  return withTenant(q.tenantId, async (tx) => {
    const rooms = await tx.room.findMany({
      where: {
        ...(q.propertyId ? { propertyId: q.propertyId } : {}),
        ...(q.roomTypeId ? { roomTypeId: q.roomTypeId } : {}),
        ...(q.buildingId ? { buildingId: q.buildingId } : {}),
        ...(q.roomIds ? { id: { in: q.roomIds } } : {}),
        ...(q.sellableOnly ? { isSellable: true } : {}),
      },
      select: { id: true, label: true, propertyId: true, roomTypeId: true, buildingId: true, parentUnitId: true, unitKind: true, isSellable: true, status: true },
      orderBy: { label: "asc" },
    });
    if (rooms.length === 0) return [];

    const roomIds = rooms.map((r) => r.id);
    const components = await tx.room.findMany({ where: { parentUnitId: { in: roomIds } }, select: { id: true, parentUnitId: true } });
    const componentsOf = new Map<string, string[]>();
    for (const c of components) componentsOf.set(c.parentUnitId!, [...(componentsOf.get(c.parentUnitId!) ?? []), c.id]);

    const ledgerRows = await tx.unitOccupancy.findMany({
      where: {
        roomId: { in: [...new Set([...roomIds, ...components.map((c) => c.id)])] },
        blocking: true,
        startDate: { lt: to },
        OR: [{ endDate: null }, { endDate: { gt: from } }],
      },
      select: { roomId: true, kind: true, sourceType: true, sourceId: true, startDate: true, endDate: true },
    });
    const holdIds = ledgerRows.filter((r) => r.sourceType === "INVENTORY_HOLD").map((r) => r.sourceId);
    const expiredHolds = new Set(
      holdIds.length
        ? (await tx.inventoryHold.findMany({ where: { id: { in: holdIds }, expiresAt: { lte: new Date() } }, select: { id: true } })).map((h) => h.id)
        : [],
    );
    const rowsByRoom = new Map<string, typeof ledgerRows>();
    for (const row of ledgerRows) {
      if (row.sourceType === "INVENTORY_HOLD" && expiredHolds.has(row.sourceId)) continue;
      rowsByRoom.set(row.roomId, [...(rowsByRoom.get(row.roomId) ?? []), row]);
    }

    const eligibility = await loadEligibility(tx, roomIds);
    const activeByProperty = new Map<string, Set<AccommodationOperatingModel>>();
    for (const propertyId of new Set(rooms.map((r) => r.propertyId))) {
      activeByProperty.set(propertyId, new Set((await resolveEffectiveModels(tx, propertyId)).active));
    }

    return rooms.map((room) => {
      const reasons: UnavailableReason[] = [];
      const conflicts: UnitAvailability["conflicts"] = [];
      const seen = new Set<string>();
      const consider = (unitId: string, viaComponent: boolean) => {
        for (const row of rowsByRoom.get(unitId) ?? []) {
          const key = `${row.sourceType}:${row.sourceId}`;
          if (seen.has(key)) continue;
          seen.add(key);
          conflicts.push({ kind: row.kind, startDate: formatDate(row.startDate), endDate: row.endDate ? formatDate(row.endDate) : null, viaComponent });
        }
      };
      consider(room.id, false);
      for (const componentId of componentsOf.get(room.id) ?? []) consider(componentId, true);
      if (conflicts.length > 0) reasons.push("COMMITTED");

      const statusReason = STATUS_EXCLUSIONS[room.status];
      if (statusReason) reasons.push(statusReason);
      if (!room.isSellable) reasons.push("NOT_SELLABLE");

      const eligibleModels = eligibleModelsOn(eligibility.get(room.id)!, from, activeByProperty.get(room.propertyId)!);
      if (q.model && !eligibleModels.includes(q.model)) reasons.push("NOT_ELIGIBLE");
      if (q.hospitalityOnly && !eligibleModels.some((m) => HOSPITALITY_MODELS.has(m))) {
        if (!reasons.includes("NOT_ELIGIBLE")) reasons.push("NOT_ELIGIBLE");
      }

      const { id, ...rest } = room;
      return { roomId: id, ...rest, eligibleModels, available: reasons.length === 0, reasons, conflicts };
    });
  });
}
