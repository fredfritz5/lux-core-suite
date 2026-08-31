import { LostFoundCategory, LostFoundStatus, Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidLostFoundTransition } from "./lostFoundStateMachine.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export async function listLostFoundItems(
  tenantId: string,
  filters: { propertyId?: string; status?: LostFoundStatus } = {},
) {
  return withTenant(tenantId, (tx) =>
    tx.lostFoundItem.findMany({
      where: {
        propertyId: filters.propertyId,
        status: filters.status,
      },
      include: {
        room: true,
        reportedBy: { select: { id: true, email: true } },
        resolvedBy: { select: { id: true, email: true } },
        reportedByStaff: { select: { id: true, fullName: true } },
        resolvedByStaff: { select: { id: true, fullName: true } },
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    }),
  );
}

export async function createLostFoundItem(
  tenantId: string,
  input: {
    propertyId: string;
    roomId?: string;
    foundLocation?: string;
    category?: LostFoundCategory;
    description: string;
    reportedByUserId?: string;
    reportedByStaffId?: string;
  },
) {
  return withTenant(tenantId, (tx) => tx.lostFoundItem.create({ data: { tenantId, ...input } }));
}

async function runTransition(
  tx: Prisma.TransactionClient,
  itemId: string,
  to: LostFoundStatus,
  extra: Prisma.LostFoundItemUncheckedUpdateInput = {},
  contextPropertyId?: string,
) {
  const item = await tx.lostFoundItem.findUniqueOrThrow({ where: { id: itemId } });
  assertPropertyContextMatch(item.propertyId, contextPropertyId);
  assertValidLostFoundTransition(item.status, to);
  return tx.lostFoundItem.update({ where: { id: itemId }, data: { status: to, ...extra } });
}

export async function claimLostFoundItem(
  tenantId: string,
  itemId: string,
  input: { claimedByName: string; claimedByContact?: string; resolvedByUserId?: string; resolvedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, (tx) =>
    runTransition(
      tx,
      itemId,
      "CLAIMED",
      {
        resolvedAt: new Date(),
        claimedByName: input.claimedByName,
        claimedByContact: input.claimedByContact,
        resolvedByUserId: input.resolvedByUserId,
        resolvedByStaffId: input.resolvedByStaffId,
      },
      contextPropertyId,
    ),
  );
}

export async function disposeLostFoundItem(
  tenantId: string,
  itemId: string,
  input: { resolutionNotes?: string; resolvedByUserId?: string; resolvedByStaffId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, (tx) =>
    runTransition(
      tx,
      itemId,
      "DISPOSED",
      {
        resolvedAt: new Date(),
        resolutionNotes: input.resolutionNotes,
        resolvedByUserId: input.resolvedByUserId,
        resolvedByStaffId: input.resolvedByStaffId,
      },
      contextPropertyId,
    ),
  );
}
