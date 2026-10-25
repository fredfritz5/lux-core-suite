import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";
import { createRoomType } from "./roomTypeService.js";
import { assertRoomTypeInProperty, createUnits } from "./unitService.js";

// UX-5 — "I have 12 Standard Rooms and 8 Deluxe Rooms", in one step.
//
// Not a second inventory writer: every record is created by the same
// createRoomType / createUnits the manual screens and the Excel import use,
// so room-type-belongs-to-property, label uniqueness, eligibility, audit
// events and the database guards all apply unchanged. What is new is only
// the orchestration — several types and their units in ONE transaction, so
// a conflict on the 19th room cannot leave the first 18 half-created.

export interface QuickSetupGroup {
  // Either an existing room type...
  roomTypeId?: string;
  // ...or a name (and rate) for one to be created. A name that already
  // exists exactly at this property is REUSED, never duplicated.
  name?: string;
  basePrice?: number;
  maxAdults?: number;
  maxChildren?: number;
  count: number;
  labelPrefix?: string;
  startNumber?: number;
}

export interface QuickSetupInput {
  tenantId: string;
  propertyId: string;
  groups: QuickSetupGroup[];
  actorStaffId?: string;
  // Creating a NEW room type needs "properties" (the permission POST
  // /room-types demands); adding units needs accommodation.inventory.manage
  // (the route's own gate). A role with only the latter may add units to
  // existing types.
  canCreateRoomTypes: boolean;
}

export class QuickSetupError extends Error {
  constructor(
    public readonly code: "LABEL_CONFLICT" | "AMBIGUOUS_ROOM_TYPE" | "ROOM_TYPE_NOT_ALLOWED",
    message: string,
    public readonly status: 403 | 409,
    public readonly conflicts?: string[],
  ) {
    super(message);
  }
}

// "SR-" + 1..12 -> SR-1 ... SR-12; no prefix -> plain room numbers (101, 102...).
// Deliberately NO zero padding: it surprises owners (98..101 would become
// 098), and every list already sorts labels naturally (1, 2, 10, not 1, 10, 2).
export function generateLabels(prefix: string | undefined, startNumber: number, count: number): string[] {
  return Array.from({ length: count }, (_, i) => `${prefix ?? ""}${startNumber + i}`);
}

export async function quickSetupUnits(input: QuickSetupInput) {
  const plans = input.groups.map((group) => ({
    group,
    labels: generateLabels(group.labelPrefix?.trim(), group.startNumber ?? 1, group.count),
  }));

  return withTenant(input.tenantId, async (tx) => {
    // 1. Refuse any label clash BEFORE writing anything: within the request,
    //    and against rooms that already exist at this property.
    const all = plans.flatMap((p) => p.labels);
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const label of all) (seen.has(label) ? repeated : seen).add(label);
    const existing = await tx.room.findMany({ where: { propertyId: input.propertyId, label: { in: all } }, select: { label: true } });
    const conflicts = [...new Set([...repeated, ...existing.map((r) => r.label)])];
    if (conflicts.length > 0) {
      const shown = conflicts.slice(0, 8).join(", ");
      throw new QuickSetupError(
        "LABEL_CONFLICT",
        `These room numbers are already in use or repeated: ${shown}${conflicts.length > 8 ? ` and ${conflicts.length - 8} more` : ""}. Nothing was added. Change the prefix or starting number.`,
        409,
        conflicts,
      );
    }

    // 2. Resolve each group's room type, creating only what is genuinely new.
    const results = [];
    for (const { group, labels } of plans) {
      let roomTypeId: string;
      let roomTypeName: string;
      let createdType = false;
      if (group.roomTypeId) {
        await assertRoomTypeInProperty(tx, group.roomTypeId, input.propertyId); // 400 if it belongs to another property
        roomTypeId = group.roomTypeId;
        roomTypeName = (await tx.roomType.findUniqueOrThrow({ where: { id: roomTypeId }, select: { name: true } })).name;
      } else {
        const name = group.name!.trim();
        const matches = await tx.roomType.findMany({ where: { propertyId: input.propertyId, name }, select: { id: true, name: true }, take: 2 });
        if (matches.length > 1) {
          throw new QuickSetupError("AMBIGUOUS_ROOM_TYPE", `More than one room type is named "${name}". Pick the one you mean from the list instead.`, 409);
        }
        if (matches.length === 1) {
          roomTypeId = matches[0].id;
          roomTypeName = matches[0].name;
        } else {
          if (!input.canCreateRoomTypes) {
            throw new QuickSetupError("ROOM_TYPE_NOT_ALLOWED", "Your role can add rooms to existing types but not create new room types. Ask an Owner.", 403);
          }
          const created = await createRoomType(
            {
              tenantId: input.tenantId,
              propertyId: input.propertyId,
              data: {
                name,
                basePrice: group.basePrice!,
                ...(group.maxAdults !== undefined ? { maxAdults: group.maxAdults } : {}),
                ...(group.maxChildren !== undefined ? { maxChildren: group.maxChildren } : {}),
              },
            },
            tx,
          );
          roomTypeId = created.id;
          roomTypeName = created.name;
          createdType = true;
        }
      }

      const units = await createUnits({ tenantId: input.tenantId, propertyId: input.propertyId, roomTypeId, labels, attributes: {}, actorStaffId: input.actorStaffId }, tx);
      results.push({ roomTypeId, roomTypeName, createdType, count: units.length, labels: units.map((u) => u.label) });
    }

    const total = results.reduce((n, r) => n + r.count, 0);
    await recordAuditEvent(tx, input.tenantId, {
      action: "accommodation.quick_setup",
      resourceType: "unit",
      propertyId: input.propertyId,
      businessUnitId: "accommodation",
      metadata: { totalUnits: total, groups: results.map((r) => ({ roomType: r.roomTypeName, createdType: r.createdType, count: r.count })) },
    });
    return { totalUnits: total, groups: results };
  });
}
