import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { recordMovement } from "../inventory/inventoryService.js";

// Phase 5 (inventory: stock counts, transfers, equipment, 2026-08-31) —
// see the schema comment on InventoryTransfer for the design reasoning.
// The state machine is deliberately linear (no going back a step) and
// enforced here, not via a shared state-machine helper, since it's a
// short 6-state flow specific to this one model.

export class InvalidTransferTransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Can't move a transfer from ${from} to ${to}.`);
  }
}

export class TransferItemBusinessUnitMismatchError extends Error {
  constructor() {
    super("That item doesn't belong to the Business Unit this transfer is coming from.");
  }
}

const transferInclude = {
  item: { select: { id: true, name: true, unit: true, businessUnitId: true } },
  toItem: { select: { id: true, name: true, unit: true, businessUnitId: true } },
  requestedBy: { select: { id: true, fullName: true } },
  respondedBy: { select: { id: true, fullName: true } },
} as const;

export function listInventoryTransfers(
  tenantId: string,
  filters: { propertyId?: string; businessUnitId?: string; status?: string } = {},
) {
  return withTenant(tenantId, (tx) =>
    tx.inventoryTransfer.findMany({
      where: {
        propertyId: filters.propertyId,
        status: filters.status as never,
        ...(filters.businessUnitId
          ? { OR: [{ fromBusinessUnitId: filters.businessUnitId }, { toBusinessUnitId: filters.businessUnitId }] }
          : {}),
      },
      include: transferInclude,
      orderBy: { createdAt: "desc" },
    }),
  );
}

// Bar: "request 20 chicken wings from Restaurant" — itemId is the item
// as it exists in fromBusinessUnitId; the destination Business Unit
// doesn't need a matching item yet (it may not have one at all until
// receiveTransfer picks or creates one).
export async function requestTransfer(
  tenantId: string,
  input: {
    propertyId: string;
    fromBusinessUnitId: string;
    toBusinessUnitId: string;
    itemId: string;
    quantity: number;
    notes?: string;
  },
  requestedByStaffId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: input.itemId }, select: { propertyId: true, businessUnitId: true } });
    assertPropertyContextMatch(item.propertyId, input.propertyId);
    if (item.businessUnitId !== input.fromBusinessUnitId) throw new TransferItemBusinessUnitMismatchError();

    return tx.inventoryTransfer.create({
      data: {
        tenantId,
        propertyId: input.propertyId,
        fromBusinessUnitId: input.fromBusinessUnitId,
        toBusinessUnitId: input.toBusinessUnitId,
        itemId: input.itemId,
        quantity: input.quantity,
        notes: input.notes,
        requestedByStaffId,
      },
      include: transferInclude,
    });
  });
}

export async function respondToTransfer(
  tenantId: string,
  id: string,
  accept: boolean,
  respondedByStaffId?: string,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const transfer = await tx.inventoryTransfer.findUniqueOrThrow({ where: { id } });
    assertPropertyContextMatch(transfer.propertyId, contextPropertyId);
    if (transfer.status !== "REQUESTED") throw new InvalidTransferTransitionError(transfer.status, accept ? "ACCEPTED" : "REJECTED");

    return tx.inventoryTransfer.update({
      where: { id },
      data: { status: accept ? "ACCEPTED" : "REJECTED", respondedByStaffId, respondedAt: new Date() },
      include: transferInclude,
    });
  });
}

// The Business Unit giving up stock actually issues it — this is where
// the source item's own stock actually decreases (TRANSFER_OUT), through
// the same recordMovement choke point every other mutation uses.
export async function issueTransfer(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const transfer = await tx.inventoryTransfer.findUniqueOrThrow({ where: { id } });
    assertPropertyContextMatch(transfer.propertyId, contextPropertyId);
    if (transfer.status !== "ACCEPTED") throw new InvalidTransferTransitionError(transfer.status, "ISSUED");

    await recordMovement(
      tx,
      tenantId,
      transfer.itemId,
      "TRANSFER_OUT",
      -Number(transfer.quantity),
      { note: `Transfer ${transfer.id} to ${transfer.toBusinessUnitId}` },
      contextPropertyId,
    );

    return tx.inventoryTransfer.update({ where: { id }, data: { status: "ISSUED", issuedAt: new Date() }, include: transferInclude });
  });
}

// The receiving Business Unit picks (or has already created) the
// InventoryItem in its own catalog this transfer's stock lands in —
// TRANSFER_IN, the other half of the "recorded on both sides" guarantee.
export async function receiveTransfer(tenantId: string, id: string, toItemId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const transfer = await tx.inventoryTransfer.findUniqueOrThrow({ where: { id } });
    assertPropertyContextMatch(transfer.propertyId, contextPropertyId);
    if (transfer.status !== "ISSUED") throw new InvalidTransferTransitionError(transfer.status, "RECEIVED");

    const destItem = await tx.inventoryItem.findUniqueOrThrow({ where: { id: toItemId }, select: { propertyId: true, businessUnitId: true } });
    assertPropertyContextMatch(destItem.propertyId, contextPropertyId);
    if (destItem.businessUnitId !== transfer.toBusinessUnitId) throw new TransferItemBusinessUnitMismatchError();

    await recordMovement(
      tx,
      tenantId,
      toItemId,
      "TRANSFER_IN",
      Number(transfer.quantity),
      { note: `Transfer ${transfer.id} from ${transfer.fromBusinessUnitId}` },
      contextPropertyId,
    );

    return tx.inventoryTransfer.update({
      where: { id },
      data: { status: "RECEIVED", toItemId, receivedAt: new Date() },
      include: transferInclude,
    });
  });
}

export async function cancelTransfer(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const transfer = await tx.inventoryTransfer.findUniqueOrThrow({ where: { id } });
    assertPropertyContextMatch(transfer.propertyId, contextPropertyId);
    if (transfer.status !== "REQUESTED" && transfer.status !== "ACCEPTED") {
      throw new InvalidTransferTransitionError(transfer.status, "CANCELLED");
    }
    return tx.inventoryTransfer.update({ where: { id }, data: { status: "CANCELLED" }, include: transferInclude });
  });
}
