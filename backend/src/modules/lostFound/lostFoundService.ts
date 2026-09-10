import { LostFoundCategory, LostFoundStatus, Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertValidLostFoundTransition } from "./lostFoundStateMachine.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { publishEvent } from "../../shared/events/outbox.js";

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
  return withTenant(tenantId, async (tx) => {
    const item = await tx.lostFoundItem.create({ data: { tenantId, ...input } });

    // A found item is only relevant to guests actually staying at this
    // branch right now — not every guest who's ever stayed. Their contact
    // info travels in the event payload itself rather than the subscriber
    // re-querying, since the subscriber has no tenant/transaction context
    // of its own (see notificationEventSubscriber.ts).
    const inHouseGuests = await tx.reservation.findMany({
      where: { propertyId: input.propertyId, status: "CHECKED_IN" },
      select: { guest: { select: { id: true, name: true, email: true, phone: true } } },
      distinct: ["guestId"],
    });

    await publishEvent(tx, tenantId, "lostfound.item_found", {
      itemId: item.id,
      propertyId: input.propertyId,
      description: input.description,
      category: input.category ?? null,
      foundLocation: input.foundLocation ?? null,
      guests: inHouseGuests.map((r) => r.guest),
    });

    return item;
  });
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
