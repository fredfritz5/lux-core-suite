import type { InventoryBlockKind, InventoryBlockStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";
import { describeConflicts, isExclusionViolation, lockUnitFamily, UnitUnavailableForCommitmentError } from "./occupancy.js";
import { assertValidCommitmentRange, formatDate } from "./stayDates.js";
import { InventoryValidationError } from "./inventoryErrors.js";

// P2 Package 1 (A3a) — date-ranged inventory blocks (planned maintenance,
// renovation, owner use, seasonal closure; open-ended allowed).
//
// Interaction with Room.status: Room.status remains the CURRENT housekeeping
// state (OUT_OF_SERVICE / OUT_OF_ORDER mean "right now") and is unchanged by
// blocks; blocks reserve FUTURE (or current) date ranges in the unified
// ledger. Availability honours both. A block can never silently displace a
// confirmed stay: it is an ordinary blocking commitment, so the exclusion
// constraint refuses it while any stay, hold or tenancy overlaps — the
// planner must move or cancel those first (explicitly).

export class BlockNotActiveError extends Error {
  constructor(public readonly status: string) {
    super(`This block is ${status.toLowerCase()} and can no longer be changed.`);
  }
}

class BlockConflictMarker extends Error {
  constructor(public readonly roomLabel: string) {
    super("block conflict");
  }
}

export interface CreateBlockInput {
  tenantId: string;
  propertyId: string;
  roomId: string;
  kind: InventoryBlockKind;
  startDate: Date;
  endDate?: Date | null;
  reason: string;
  maintenanceTaskId?: string;
  actorStaffId?: string;
}

export async function createBlock(input: CreateBlockInput) {
  const range = assertValidCommitmentRange(input.startDate, input.endDate);
  try {
    return await withTenant(input.tenantId, async (tx) => {
      const { room } = await lockUnitFamily(tx, input.roomId);
      if (room.propertyId !== input.propertyId) throw new PropertyMismatchError();
      if (input.maintenanceTaskId) {
        const task = await tx.maintenanceTask.findUnique({ where: { id: input.maintenanceTaskId }, select: { propertyId: true, roomId: true } });
        if (!task || task.propertyId !== room.propertyId || (task.roomId && task.roomId !== room.id)) {
          throw new InventoryValidationError("MAINTENANCE_TASK_MISMATCH", "That maintenance task belongs to another property or unit.");
        }
      }
      try {
        const block = await tx.inventoryBlock.create({
          data: {
            tenantId: input.tenantId,
            propertyId: room.propertyId,
            roomId: room.id,
            kind: input.kind,
            startDate: range.start,
            endDate: range.end,
            reason: input.reason,
            maintenanceTaskId: input.maintenanceTaskId,
            createdByStaffId: input.actorStaffId,
          },
        });
        await recordAuditEvent(tx, input.tenantId, {
          action: "inventory_block.created",
          resourceType: "inventory_block",
          resourceId: block.id,
          propertyId: room.propertyId,
          businessUnitId: "accommodation",
          metadata: { roomId: room.id, roomLabel: room.label, kind: input.kind, startDate: formatDate(range.start), endDate: range.end ? formatDate(range.end) : null },
        });
        return block;
      } catch (error) {
        if (isExclusionViolation(error)) throw new BlockConflictMarker(room.label);
        throw error;
      }
    });
  } catch (error) {
    if (error instanceof BlockConflictMarker) {
      throw new UnitUnavailableForCommitmentError(error.roomLabel, await describeConflicts(input.tenantId, input.roomId, range.start, range.end));
    }
    throw error;
  }
}

// ACTIVE -> COMPLETED (work done / unit back) or CANCELLED (planned in
// error). Either way the ledger row becomes non-blocking (history kept).
export async function closeBlock(tenantId: string, blockId: string, contextPropertyId: string | undefined, to: Extract<InventoryBlockStatus, "COMPLETED" | "CANCELLED">) {
  return withTenant(tenantId, async (tx) => {
    const block = await tx.inventoryBlock.findUniqueOrThrow({ where: { id: blockId } });
    assertPropertyContextMatch(block.propertyId, contextPropertyId);
    const result = await tx.inventoryBlock.updateMany({ where: { id: blockId, status: "ACTIVE" }, data: { status: to, releasedAt: new Date() } });
    if (result.count === 0) {
      const current = await tx.inventoryBlock.findUniqueOrThrow({ where: { id: blockId } });
      if (current.status === to) return current;
      throw new BlockNotActiveError(current.status);
    }
    await recordAuditEvent(tx, tenantId, {
      action: to === "COMPLETED" ? "inventory_block.released" : "inventory_block.cancelled",
      resourceType: "inventory_block",
      resourceId: blockId,
      propertyId: block.propertyId,
      businessUnitId: "accommodation",
      changes: [{ field: "status", from: "ACTIVE", to }],
    });
    return tx.inventoryBlock.findUniqueOrThrow({ where: { id: blockId } });
  });
}

export async function listBlocks(tenantId: string, propertyId: string | undefined, status?: InventoryBlockStatus) {
  return withTenant(tenantId, (tx) =>
    tx.inventoryBlock.findMany({
      where: { ...(propertyId ? { propertyId } : {}), ...(status ? { status } : {}) },
      include: { room: { select: { id: true, label: true } } },
      orderBy: { startDate: "asc" },
      take: 500,
    }),
  );
}
