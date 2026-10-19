import { Prisma, type OccupancyKind } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { formatDate, rangesOverlap } from "./stayDates.js";

// P2 Package 1 (A3a) — shared helpers around the unified occupancy ledger
// (unit_occupancy). The ledger is written ONLY by database triggers; the
// authority is the exclusion constraint unit_occupancy_no_overlap. Nothing
// here decides availability on its own — these helpers serialise writers
// politely (advisory locks), detect the database's refusal, and describe
// conflicts to staff.

const EXCLUSION_VIOLATION_SQLSTATE = "23P01";

function errorText(error: unknown): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return `${error.code} ${error.message} ${JSON.stringify(error.meta ?? {})}`;
  if (error instanceof Prisma.PrismaClientUnknownRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return "";
}

// True when Postgres refused a write because an exclusion constraint
// detected an overlapping commitment — either the new unified ledger
// (unit_occupancy_no_overlap) or the original reservation-table guard
// (no_overlapping_reservations), which stays in place until A4.
export function isExclusionViolation(error: unknown): boolean {
  const text = errorText(error);
  return text.includes(EXCLUSION_VIOLATION_SQLSTATE) || /exclusion constraint/i.test(text);
}

export interface UnitFamily {
  room: { id: string; propertyId: string; label: string; parentUnitId: string | null; isSellable: boolean };
  // The unit itself, its composite parent (if any) and its components (if
  // any), ascending — every unit whose ledger rows this commitment can
  // touch or conflict with.
  familyIds: string[];
}

// Transaction-scoped advisory lock per unit (released automatically at
// commit/rollback, cannot outlive a crashed request), always acquired in
// ascending id order so two multi-unit writers can never deadlock. This is
// a courtesy that turns most races into an orderly wait; correctness still
// comes from the exclusion constraint.
export async function lockUnitFamily(tx: Prisma.TransactionClient, roomId: string): Promise<UnitFamily> {
  const room = await tx.room.findUniqueOrThrow({
    where: { id: roomId },
    select: { id: true, propertyId: true, label: true, parentUnitId: true, isSellable: true },
  });
  const children = await tx.room.findMany({ where: { parentUnitId: roomId }, select: { id: true } });
  const familyIds = [...new Set([room.id, ...(room.parentUnitId ? [room.parentUnitId] : []), ...children.map((c) => c.id)])].sort();
  for (const id of familyIds) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"hc:unit:" + id}, 0))`;
  }
  return { room, familyIds };
}

export interface OccupancyConflict {
  kind: OccupancyKind;
  roomId: string;
  startDate: string;
  endDate: string | null;
  viaComponent: boolean;
}

// After a refusal (the failed transaction is already rolled back), reads
// which blocking commitments overlap the requested range on the unit's
// family, so staff can be told WHAT is in the way ("under maintenance block
// until 31 Oct"). Kinds and dates only — never guest data. Advisory: the
// state may already have moved on.
export async function describeConflicts(tenantId: string, roomId: string, start: Date, end: Date | null): Promise<OccupancyConflict[]> {
  return withTenant(tenantId, async (tx) => {
    const room = await tx.room.findUnique({ where: { id: roomId }, select: { id: true, parentUnitId: true } });
    if (!room) return [];
    const children = await tx.room.findMany({ where: { parentUnitId: roomId }, select: { id: true } });
    const ids = [room.id, ...(room.parentUnitId ? [room.parentUnitId] : []), ...children.map((c) => c.id)];
    const rows = await tx.unitOccupancy.findMany({ where: { roomId: { in: ids }, blocking: true }, orderBy: { startDate: "asc" } });
    const seen = new Set<string>();
    const out: OccupancyConflict[] = [];
    for (const row of rows) {
      if (!rangesOverlap(row.startDate, row.endDate, start, end)) continue;
      const key = `${row.sourceType}:${row.sourceId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind: row.kind, roomId: row.roomId, startDate: formatDate(row.startDate), endDate: row.endDate ? formatDate(row.endDate) : null, viaComponent: row.roomId !== roomId });
    }
    return out;
  });
}

// The single domain refusal for every commitment writer (reservation, hold,
// block) when the unit is not available for the dates.
export class UnitUnavailableForCommitmentError extends Error {
  constructor(
    public readonly roomLabel: string,
    public readonly conflicts: OccupancyConflict[],
  ) {
    const first = conflicts[0];
    const what = first ? ` (${first.kind.toLowerCase().replace(/_/g, " ")} from ${first.startDate}${first.endDate ? ` to ${first.endDate}` : ", open-ended"})` : "";
    super(`Unit ${roomLabel} is not available for the requested dates${what}.`);
  }
}

export class UnitNotSellableError extends Error {
  constructor(roomLabel: string) {
    super(`Unit ${roomLabel} is not sellable on its own (it only groups component units). Book a component or mark it sellable.`);
  }
}
