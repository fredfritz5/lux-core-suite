import { Prisma, type AccommodationOperatingModel, type AccommodationUnitKind, type Room, type RoomStatus, type UnitFurnishing, type UnitModelEligibility } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { recordAuditEvent, summarizeChanges, type FieldTreatment } from "../../shared/audit/auditLog.js";
import {
  buildingInactive,
  buildingNotInProperty,
  modelNotActive,
  parentCycle,
  parentDepth,
  parentNotInProperty,
  roomTypeNotInProperty,
  RoomStatusNotEditableError,
  translateInventoryDbError,
} from "./inventoryErrors.js";
import { getActiveModels, resolveEffectiveModels } from "./accommodationModelService.js";
import { LEGACY_DEFAULT_MODEL, MODEL_CATALOG } from "./accommodationModels.js";
import { findFutureCommitments } from "./commitments.js";
import { todayUtcDate, toUtcDateOnly } from "./stayDates.js";

// P2 Package 1 (A2) — the Room table extended into the physical unit for
// every operating model. Every writer of rooms goes through this module, so
// INV-01 (room type of another property), building/parent consistency and
// INV-02 (status only through the state machine) are checked in one place;
// the database guards in migration 20261019100000 back every check up.

export interface UnitAttributes {
  name?: string;
  floor?: string;
  wing?: string;
  buildingId?: string | null;
  unitKind?: AccommodationUnitKind;
  furnishing?: UnitFurnishing | null;
  bedrooms?: number | null;
  bathrooms?: number | null;
  sizeSqm?: number | null;
  parentUnitId?: string | null;
  isSellable?: boolean;
  accessInstructions?: string | null;
}

// ------------------------------------------------------------ validation

export async function assertRoomTypeInProperty(tx: Prisma.TransactionClient, roomTypeId: string, propertyId: string): Promise<void> {
  const roomType = await tx.roomType.findUnique({ where: { id: roomTypeId }, select: { propertyId: true } });
  if (!roomType || roomType.propertyId !== propertyId) throw roomTypeNotInProperty();
}

async function assertBuildingAssignable(tx: Prisma.TransactionClient, buildingId: string, propertyId: string): Promise<void> {
  const building = await tx.building.findUnique({ where: { id: buildingId }, select: { propertyId: true, status: true } });
  if (!building || building.propertyId !== propertyId) throw buildingNotInProperty();
  if (building.status !== "ACTIVE") throw buildingInactive();
}

async function assertParentAssignable(tx: Prisma.TransactionClient, parentId: string, propertyId: string, selfId: string | null): Promise<void> {
  if (selfId && parentId === selfId) throw parentCycle();
  const parent = await tx.room.findUnique({ where: { id: parentId }, select: { propertyId: true, parentUnitId: true } });
  if (!parent || parent.propertyId !== propertyId) throw parentNotInProperty();
  if (parent.parentUnitId) throw parentDepth();
  if (selfId) {
    const children = await tx.room.count({ where: { parentUnitId: selfId } });
    if (children > 0) throw parentDepth();
  }
}

async function assertModelsActive(tx: Prisma.TransactionClient, propertyId: string, models: AccommodationOperatingModel[]): Promise<void> {
  const active = await getActiveModels(tx, propertyId);
  for (const model of models) if (!active.has(model)) throw modelNotActive(MODEL_CATALOG[model].label);
}

async function withInventoryErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const translated = translateInventoryDbError(error);
    if (translated) throw translated;
    throw error;
  }
}

function attributeData(attrs: UnitAttributes) {
  const data: Prisma.RoomUncheckedUpdateInput = {};
  for (const key of ["name", "floor", "wing", "buildingId", "unitKind", "furnishing", "bedrooms", "bathrooms", "sizeSqm", "parentUnitId", "isSellable", "accessInstructions"] as const) {
    if (attrs[key] !== undefined) (data as Record<string, unknown>)[key] = attrs[key];
  }
  return data;
}

const UNIT_AUDIT_FIELDS: Record<string, FieldTreatment> = {
  label: "plain",
  roomTypeId: "plain",
  name: "plain",
  floor: "plain",
  wing: "plain",
  buildingId: "plain",
  unitKind: "plain",
  furnishing: "plain",
  bedrooms: "plain",
  bathrooms: "plain",
  sizeSqm: "plain",
  parentUnitId: "plain",
  isSellable: "plain",
  // Access codes never enter the audit log; only the fact they changed.
  accessInstructions: "redact",
};

// ------------------------------------------------------------ eligibility

export async function loadEligibility(tx: Prisma.TransactionClient, roomIds: string[]): Promise<Map<string, UnitModelEligibility[]>> {
  const rows = roomIds.length ? await tx.unitModelEligibility.findMany({ where: { roomId: { in: roomIds } }, orderBy: [{ model: "asc" }, { effectiveFrom: "asc" }] }) : [];
  const map = new Map<string, UnitModelEligibility[]>();
  for (const id of roomIds) map.set(id, []);
  for (const row of rows) map.get(row.roomId)!.push(row);
  return map;
}

// Models a unit may be sold under on `date`: its eligibility rows effective
// that day, or — for a unit that has never had any eligibility row (every
// room created before this package by a path that sets none) — HOTEL_LODGE.
// Always intersected with the property's active models: eligibility for a
// model the property has disabled is dormant, not lost.
export function eligibleModelsOn(
  rows: UnitModelEligibility[],
  date: Date,
  activeModels: Set<AccommodationOperatingModel>,
): AccommodationOperatingModel[] {
  const day = toUtcDateOnly(date).getTime();
  const configured = rows.length === 0
    ? [LEGACY_DEFAULT_MODEL]
    : rows
        .filter((r) => r.effectiveFrom.getTime() <= day && (!r.effectiveTo || r.effectiveTo.getTime() > day))
        .map((r) => r.model);
  return [...new Set(configured)].filter((m) => activeModels.has(m));
}

export interface SetEligibilityInput {
  tenantId: string;
  roomId: string;
  contextPropertyId?: string;
  models: AccommodationOperatingModel[];
  effectiveFrom?: Date;
  actorStaffId?: string;
}

// Replaces the unit's eligible models from `effectiveFrom` (default today).
// History is preserved: an ended eligibility gets effectiveTo, it is never
// deleted (unless it would only have started on that same day). Existing
// commitments are never touched — eligibility governs what may be SOLD from
// now on, not what is already committed; the response lists the unit's
// future commitments so staff can see them.
export async function setUnitEligibility(input: SetEligibilityInput) {
  const from = toUtcDateOnly(input.effectiveFrom ?? todayUtcDate());
  const desired = [...new Set(input.models)];
  return withTenant(input.tenantId, async (tx) => {
    const room = await tx.room.findUniqueOrThrow({ where: { id: input.roomId }, select: { id: true, propertyId: true, label: true } });
    assertPropertyContextMatch(room.propertyId, input.contextPropertyId);
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"hc:unit-eligibility:" + room.id}, 0))`;
    await assertModelsActive(tx, room.propertyId, desired);

    const rows = (await loadEligibility(tx, [room.id])).get(room.id)!;
    const activeAll = new Set(Object.keys(MODEL_CATALOG) as AccommodationOperatingModel[]);
    const before = eligibleModelsOn(rows, from, activeAll);
    // A unit with no rows was implicitly HOTEL_LODGE; make that explicit
    // first so ending it is recorded like any other change.
    if (rows.length === 0) {
      rows.push(await tx.unitModelEligibility.create({
        data: { tenantId: input.tenantId, propertyId: room.propertyId, roomId: room.id, model: LEGACY_DEFAULT_MODEL, effectiveFrom: new Date(Date.UTC(1970, 0, 1)), createdByStaffId: input.actorStaffId },
      }));
    }

    for (const row of rows) {
      const openAtFrom = row.effectiveFrom.getTime() <= from.getTime() && (!row.effectiveTo || row.effectiveTo.getTime() > from.getTime());
      const startsLater = row.effectiveFrom.getTime() > from.getTime();
      if (desired.includes(row.model)) continue;
      if (openAtFrom) {
        if (row.effectiveFrom.getTime() === from.getTime()) await tx.unitModelEligibility.delete({ where: { id: row.id } });
        else await tx.unitModelEligibility.update({ where: { id: row.id }, data: { effectiveTo: from } });
      } else if (startsLater) {
        await tx.unitModelEligibility.delete({ where: { id: row.id } });
      }
    }
    const remaining = await tx.unitModelEligibility.findMany({ where: { roomId: room.id } });
    for (const model of desired) {
      const covered = remaining.some((r) => r.model === model && r.effectiveFrom.getTime() <= from.getTime() && (!r.effectiveTo || r.effectiveTo.getTime() > from.getTime()));
      if (covered) continue;
      // Re-open an eligibility that ended exactly at `from` rather than
      // stacking a second adjacent row.
      const adjacent = remaining.find((r) => r.model === model && r.effectiveTo && r.effectiveTo.getTime() === from.getTime());
      if (adjacent) await tx.unitModelEligibility.update({ where: { id: adjacent.id }, data: { effectiveTo: null } });
      else await tx.unitModelEligibility.create({ data: { tenantId: input.tenantId, propertyId: room.propertyId, roomId: room.id, model, effectiveFrom: from, createdByStaffId: input.actorStaffId } });
    }

    const finalRows = (await loadEligibility(tx, [room.id])).get(room.id)!;
    const after = eligibleModelsOn(finalRows, from, activeAll);
    if (JSON.stringify([...before].sort()) !== JSON.stringify([...after].sort())) {
      await recordAuditEvent(tx, input.tenantId, {
        action: "unit.eligibility_changed",
        resourceType: "unit",
        resourceId: room.id,
        propertyId: room.propertyId,
        businessUnitId: "accommodation",
        changes: [{ field: "eligibleModels", from: [...before].sort(), to: [...after].sort() }],
        metadata: { effectiveFrom: from.toISOString().slice(0, 10), label: room.label },
      });
    }
    const futureCommitments = await findFutureCommitments(tx, { roomIds: [room.id] }, from);
    return { roomId: room.id, effectiveFrom: from, eligibleModels: after, rows: finalRows, futureCommitmentsUnaffected: futureCommitments.length };
  });
}

// ------------------------------------------------------------ create / update

export interface CreateUnitsInput {
  tenantId: string;
  propertyId: string;
  roomTypeId: string;
  labels: string[];
  attributes: UnitAttributes;
  eligibleModels?: AccommodationOperatingModel[];
  actorStaffId?: string;
}

// `existingTx` (opt-in, same contract as withTenant): a caller already inside
// a transaction — an Excel-import batch or quick setup — shares it, so the
// units, their eligibility rows and the audit event commit or roll back with
// the caller's own writes. Omitted, behaviour is exactly what it always was.
export async function createUnits(input: CreateUnitsInput, existingTx?: Prisma.TransactionClient): Promise<Room[]> {
  return withInventoryErrors(() =>
    withTenant(input.tenantId, async (tx) => {
      await assertRoomTypeInProperty(tx, input.roomTypeId, input.propertyId);
      if (input.attributes.buildingId) await assertBuildingAssignable(tx, input.attributes.buildingId, input.propertyId);
      if (input.attributes.parentUnitId) await assertParentAssignable(tx, input.attributes.parentUnitId, input.propertyId, null);
      if (input.eligibleModels) await assertModelsActive(tx, input.propertyId, input.eligibleModels);

      const base = { tenantId: input.tenantId, propertyId: input.propertyId, roomTypeId: input.roomTypeId, ...attributeData(input.attributes) };
      const rooms = input.labels.length === 1
        ? [await tx.room.create({ data: { ...(base as Prisma.RoomUncheckedCreateInput), label: input.labels[0] } })]
        : await tx.room.createManyAndReturn({ data: input.labels.map((label) => ({ ...(base as Prisma.RoomUncheckedCreateInput), label })) });

      if (input.eligibleModels && input.eligibleModels.length > 0) {
        const from = todayUtcDate();
        await tx.unitModelEligibility.createMany({
          data: rooms.flatMap((room) =>
            [...new Set(input.eligibleModels)].map((model) => ({
              tenantId: input.tenantId,
              propertyId: input.propertyId,
              roomId: room.id,
              model,
              effectiveFrom: from,
              createdByStaffId: input.actorStaffId,
            })),
          ),
        });
      }

      await recordAuditEvent(tx, input.tenantId, {
        action: "unit.created",
        resourceType: "unit",
        resourceId: rooms.length === 1 ? rooms[0].id : null,
        propertyId: input.propertyId,
        businessUnitId: "accommodation",
        changes: rooms.length === 1 ? summarizeChanges(null, { ...rooms[0] } as unknown as Record<string, unknown>, UNIT_AUDIT_FIELDS) : undefined,
        metadata: rooms.length === 1 ? { label: rooms[0].label } : { bulk: true, count: rooms.length, labels: rooms.map((r) => r.label) },
      });
      return rooms;
    }, existingTx),
  );
}

export interface UpdateUnitInput {
  tenantId: string;
  roomId: string;
  contextPropertyId?: string;
  roomTypeId?: string;
  label?: string;
  // Accepted only as a no-op when it equals the current status (the
  // existing room editor always resubmits it); any real change is refused
  // (INV-02).
  status?: RoomStatus;
  attributes: UnitAttributes;
}

export async function updateUnit(input: UpdateUnitInput): Promise<Room> {
  return withInventoryErrors(() =>
    withTenant(input.tenantId, async (tx) => {
      const existing = await tx.room.findUniqueOrThrow({ where: { id: input.roomId } });
      assertPropertyContextMatch(existing.propertyId, input.contextPropertyId);

      if (input.status !== undefined && input.status !== existing.status) {
        throw new RoomStatusNotEditableError(existing.status, input.status);
      }
      if (input.roomTypeId !== undefined && input.roomTypeId !== existing.roomTypeId) {
        await assertRoomTypeInProperty(tx, input.roomTypeId, existing.propertyId);
      }
      const attrs = input.attributes;
      if (attrs.buildingId && attrs.buildingId !== existing.buildingId) await assertBuildingAssignable(tx, attrs.buildingId, existing.propertyId);
      if (attrs.parentUnitId && attrs.parentUnitId !== existing.parentUnitId) await assertParentAssignable(tx, attrs.parentUnitId, existing.propertyId, existing.id);

      const data: Prisma.RoomUncheckedUpdateInput = {
        ...attributeData(attrs),
        ...(input.roomTypeId !== undefined ? { roomTypeId: input.roomTypeId } : {}),
        ...(input.label !== undefined ? { label: input.label } : {}),
      };
      const updated = await tx.room.update({ where: { id: existing.id }, data });

      const changes = summarizeChanges(existing as unknown as Record<string, unknown>, data as Record<string, unknown>, UNIT_AUDIT_FIELDS);
      if (changes.length > 0) {
        await recordAuditEvent(tx, input.tenantId, {
          action: "unit.updated",
          resourceType: "unit",
          resourceId: existing.id,
          propertyId: existing.propertyId,
          businessUnitId: "accommodation",
          changes,
          metadata: { label: updated.label },
        });
      }
      return updated;
    }),
  );
}

// ------------------------------------------------------------ presentation

type RoomLike = Room & { building?: { accessInstructions: string | null } | null };

// Access instructions (key-safe codes, door codes) are returned only to
// callers holding accommodation.inventory.manage; everyone else sees that
// instructions exist, never their content.
export function presentUnit<T extends RoomLike>(room: T, canSeeAccess: boolean) {
  const out: Record<string, unknown> = { ...room, hasAccessInstructions: Boolean(room.accessInstructions) };
  if (!canSeeAccess) out.accessInstructions = null;
  if (room.building) {
    out.building = {
      ...room.building,
      hasAccessInstructions: Boolean(room.building.accessInstructions),
      accessInstructions: canSeeAccess ? room.building.accessInstructions : null,
    };
  }
  return out;
}

// Adds each unit's effective eligibility today (intersected with its
// property's active models) and its configured eligibility rows.
export async function decorateUnitsWithEligibility<T extends Room>(tx: Prisma.TransactionClient, rooms: T[]) {
  const eligibility = await loadEligibility(tx, rooms.map((r) => r.id));
  const activeByProperty = new Map<string, Set<AccommodationOperatingModel>>();
  for (const propertyId of new Set(rooms.map((r) => r.propertyId))) {
    activeByProperty.set(propertyId, new Set((await resolveEffectiveModels(tx, propertyId)).active));
  }
  const today = todayUtcDate();
  return rooms.map((room) => ({
    room,
    eligibleModels: eligibleModelsOn(eligibility.get(room.id)!, today, activeByProperty.get(room.propertyId)!),
    eligibility: eligibility.get(room.id)!,
  }));
}
