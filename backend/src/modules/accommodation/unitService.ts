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

// AC-S2 — every room is sellable. The former per-unit eligibility rows (unit_model_eligibility) are dormant data and no
// longer decide anything: a room tagged for an obsolete model must never become unbookable. The signature is unchanged so
// existing callers keep working; the result is the single implicit stay type whenever it is active (it always is).
export function eligibleModelsOn(
  _rows: UnitModelEligibility[],
  _date: Date,
  activeModels: Set<AccommodationOperatingModel>,
): AccommodationOperatingModel[] {
  return activeModels.has(LEGACY_DEFAULT_MODEL) ? [LEGACY_DEFAULT_MODEL] : [];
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
