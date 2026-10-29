import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent, recordDeniedAuditEvent } from "../../shared/audit/auditLog.js";
import { assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import type { AuthContext } from "../auth/authMiddleware.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";
import { isBusinessUnitActiveForRequest } from "../businessUnits/businessUnitService.js";
import { isBusinessUnitEntitled } from "../subscriptions/subscriptionService.js";
import { getReservationFolio } from "../reservations/folioService.js";

// P2-06 - ONE secure, shared way to charge a Business Unit sale to a guest's stay. It replaces the weakly-validated copies
// ("take whatever reservationId the client sent") with a single checked contract, and records every link.
//
// What a room charge IS in this system: the source sale (a restaurant / bar / coffee-shop order) carries the stay's
// reservationId, which makes it a line on the guest FOLIO (the folio is computed from the sales - unchanged). Nothing is paid
// at that moment: no Payment row, no cash movement, no session attribution. The guest's folio balance is settled later, at the
// front desk, through the ordinary payment path. The sale stays attributed to its OWN Business Unit (a restaurant sale charged
// to a room is restaurant revenue, not accommodation revenue). `room_charge_postings` records the link, who made it, the
// reconciled amount and any reversal; it is evidence and a dedupe guard, not a second ledger.
//
// Independence: nothing here runs unless a sale is explicitly charged to a room. A Restaurant-only organization never
// reaches this code, and asking it for a room charge there is a clear "not available" answer, not an error elsewhere.

export class RoomChargeError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number, public readonly details?: Record<string, unknown>) {
    super(message);
  }
}
const fail = (code: string, message: string, status: number, details?: Record<string, unknown>): never => {
  throw new RoomChargeError(code, message, status, details);
};

type Tx = Prisma.TransactionClient;
const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

// ----------------------------------------------------------------------------------------------- sources
interface LoadedSource {
  id: string;
  propertyId: string;
  status: string;
  reservationId: string | null;
  roomId: string | null;
  total: Prisma.Decimal;
}
interface SourceAdapter {
  type: string;
  table: string; // for the row lock
  businessUnitId: string;
  settleKey: Resource;
  voidKey: Resource;
  notChargeable: string[]; // statuses that can no longer be charged to a room
  load(tx: Tx, id: string): Promise<LoadedSource | null>;
}

// Totals use the SAME formula as the folio line for the same sale (item price snapshot + options/modifiers, x quantity,
// voided lines excluded), so a posting's amount reconciles to the folio exactly.
const SOURCES: Readonly<Record<string, SourceAdapter>> = {
  kitchen_order: {
    type: "kitchen_order", table: "kitchen_orders", businessUnitId: "restaurant", settleKey: "restaurant.orders.settle", voidKey: "restaurant.pos.void", notChargeable: ["PAID", "CANCELLED", "VOIDED"],
    async load(tx, id) {
      const o = await tx.kitchenOrder.findUnique({ where: { id }, include: { items: { include: { options: true } } } });
      if (!o) return null;
      const total = o.items.filter((i) => !i.voidedAt).reduce((s, i) => s.plus(D(i.unitPrice).plus(i.options.reduce((x, op) => x.plus(op.priceDelta), D(0))).times(i.quantity)), D(0));
      return { id: o.id, propertyId: o.propertyId, status: o.status, reservationId: o.reservationId, roomId: o.roomId, total };
    },
  },
  bar_order: {
    type: "bar_order", table: "bar_orders", businessUnitId: "bar", settleKey: "bar.orders.settle", voidKey: "bar.pos.void", notChargeable: ["PAID", "CANCELLED", "VOIDED"],
    async load(tx, id) {
      const o = await tx.barOrder.findUnique({ where: { id }, include: { items: { include: { modifiers: true } } } });
      if (!o) return null;
      const total = o.items.filter((i) => !i.voidedAt).reduce((s, i) => s.plus(D(i.unitPrice).plus(i.modifiers.reduce((x, m) => x.plus(m.priceDelta), D(0))).times(i.quantity)), D(0));
      return { id: o.id, propertyId: o.propertyId, status: o.status, reservationId: o.reservationId, roomId: o.roomId, total };
    },
  },
  coffee_shop_order: {
    type: "coffee_shop_order", table: "coffee_shop_orders", businessUnitId: "coffee_shop", settleKey: "coffeeShop.orders.settle", voidKey: "coffeeShop.pos.void", notChargeable: ["PAID", "CANCELLED", "VOIDED"],
    async load(tx, id) {
      const o = await tx.coffeeShopOrder.findUnique({ where: { id }, include: { items: { include: { modifiers: true } } } });
      if (!o) return null;
      const total = o.items.filter((i) => !i.voidedAt).reduce((s, i) => s.plus(D(i.unitPrice).plus(i.modifiers.reduce((x, m) => x.plus(m.priceDelta), D(0))).times(i.quantity)), D(0));
      return { id: o.id, propertyId: o.propertyId, status: o.status, reservationId: o.reservationId, roomId: o.roomId, total };
    },
  },
};

// ----------------------------------------------------------------------------------------------- the stay
export interface ChargeableStay {
  id: string;
  roomId: string;
  propertyId: string;
}

// The single place that decides "is this a stay a sale may be charged to RIGHT NOW". Takes a SHARE lock on the reservation row
// that is held until the caller's transaction ends; checkout takes the exclusive lock first (see transitionReservation), so a
// charge and a checkout can never interleave: either the charge commits first and the checkout sees it in the folio, or the
// checkout wins and this call sees CHECKED_OUT and refuses.
export async function resolveChargeableStay(
  tx: Tx,
  input: { tenantId: string; propertyId: string; reservationId?: string | null; roomId?: string | null },
): Promise<ChargeableStay> {
  const [active, entitled] = await Promise.all([isBusinessUnitActiveForRequest(input.tenantId, "accommodation", input.propertyId), isBusinessUnitEntitled(input.tenantId, "accommodation")]);
  if (!active || !entitled) return fail("ROOM_CHARGE_NOT_AVAILABLE", "Charging to a room is not available at this property.", 409);

  let reservationId = input.reservationId ?? null;
  if (!reservationId) {
    if (!input.roomId) return fail("STAY_REQUIRED", "Name the stay or the room to charge.", 400);
    const found = await tx.reservation.findFirst({ where: { roomId: input.roomId, propertyId: input.propertyId, status: "CHECKED_IN" }, orderBy: { checkIn: "desc" }, select: { id: true } });
    if (!found) return fail("NO_ACTIVE_STAY", "There is no checked-in guest in that room.", 409);
    reservationId = found.id;
  }
  const locked = await tx.$queryRaw<{ id: string; status: string; propertyId: string; roomId: string }[]>`
    SELECT id, status, "propertyId", "roomId" FROM reservations WHERE id = ${reservationId} FOR SHARE`;
  const stay = locked[0];
  // A stay at another property is "not found", exactly like a stay that does not exist.
  if (!stay || stay.propertyId !== input.propertyId) return fail("STAY_NOT_FOUND", "That stay was not found at this property.", 404);
  if (stay.status !== "CHECKED_IN") return fail("STAY_NOT_ACTIVE", "That guest is not currently checked in.", 409, { stayStatus: stay.status });
  if (input.roomId && input.roomId !== stay.roomId) return fail("ROOM_STAY_MISMATCH", "That room does not belong to this stay.", 409);
  return { id: stay.id, roomId: stay.roomId, propertyId: stay.propertyId };
}

// ----------------------------------------------------------------------------------------------- presentation
type PostingRow = Prisma.RoomChargePostingGetPayload<object>;
const present = (p: PostingRow, extra: { sourceStatus?: string | null; folioLineMatches?: boolean | null } = {}) => ({
  id: p.id,
  sourceType: p.sourceType,
  sourceId: p.sourceId,
  businessUnitId: p.businessUnitId,
  propertyId: p.propertyId,
  reservationId: p.reservationId,
  roomId: p.roomId,
  amount: p.amount.toFixed(2),
  status: p.status,
  origin: p.origin,
  postedByUserId: p.postedByUserId,
  postedAt: p.postedAt,
  reversedAt: p.reversedAt,
  reversedByUserId: p.reversedByUserId,
  reversalReason: p.reversalReason,
  // A charge whose source sale was later voided/cancelled has dropped off the folio automatically; say so.
  effectiveStatus: p.status === "POSTED" && extra.sourceStatus && ["VOIDED", "CANCELLED"].includes(extra.sourceStatus) ? "VOIDED_WITH_SOURCE" : p.status,
  sourceStatus: extra.sourceStatus ?? null,
  ...(extra.folioLineMatches !== undefined ? { folioLineMatches: extra.folioLineMatches } : {}),
  paymentCollected: false, // a room charge is a receivable on the guest folio, never a collection
});

async function folioLineMatches(tx: Tx, tenantId: string, p: PostingRow): Promise<boolean | null> {
  try {
    const folio = await getReservationFolio(tenantId, p.reservationId, tx);
    const lines = [...folio.charges.kitchen, ...folio.charges.bar, ...folio.charges.coffeeShop] as { id: string; amount: number }[];
    const line = lines.find((l) => l.id === p.sourceId);
    return line ? Math.abs(line.amount - Number(p.amount)) < 0.005 : false;
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------------------------- authorization
async function mayPost(auth: AuthContext, src: SourceAdapter, propertyId: string): Promise<boolean> {
  const record = { businessUnitId: src.businessUnitId };
  return (await hasPermissionInContext(auth, propertyId, src.settleKey, record)) || (await hasPermissionInContext(auth, propertyId, "roomCharge.post", record));
}
// Undoing a charge is a correction: it needs the unit's void authority, cross-unit financial oversight, or an explicit grant.
async function mayReverse(auth: AuthContext, src: SourceAdapter, propertyId: string): Promise<boolean> {
  const record = { businessUnitId: src.businessUnitId };
  for (const key of [src.voidKey, "payments.refund", "roomCharge.reverse"] as Resource[]) if (await hasPermissionInContext(auth, propertyId, key, record)) return true;
  return false;
}

// ----------------------------------------------------------------------------------------------- post
export async function postChargeToRoom(
  auth: AuthContext,
  contextPropertyId: string | undefined,
  input: { sourceType: string; sourceId: string; reservationId?: string; roomId?: string; idempotencyKey: string },
) {
  const src = SOURCES[input.sourceType];
  if (!src) return fail("SOURCE_NOT_SUPPORTED", `"${input.sourceType}" cannot be charged to a room yet.`, 400);
  const key = input.idempotencyKey?.trim();
  if (!key || key.length < 8 || key.length > 80) return fail("IDEMPOTENCY_KEY_REQUIRED", "Send a unique idempotencyKey (8-80 characters) with every room charge so a retry cannot post it twice.", 400);

  try {
    return await withTenant(auth.tenantId, async (tx) => {
      // A retry of the same request is answered from the record, before anything else is evaluated.
      const prior = await tx.roomChargePosting.findUnique({ where: { tenantId_idempotencyKey: { tenantId: auth.tenantId, idempotencyKey: key } } });
      if (prior) {
        if (prior.sourceType !== input.sourceType || prior.sourceId !== input.sourceId) return fail("IDEMPOTENCY_KEY_REUSED", "That idempotency key was already used for a different charge.", 409);
        // The replay is revealed only to someone still entitled to see this outlet's charges.
        if (!(await mayPost(auth, src, prior.propertyId))) return fail("SOURCE_NOT_FOUND", "Sale not found.", 404);
        return { created: false as const, posting: present(prior) };
      }

      const notFound = () => fail("SOURCE_NOT_FOUND", "Sale not found.", 404);
      // Serialize concurrent charges of the same sale.
      await tx.$queryRawUnsafe(`SELECT id FROM ${src.table} WHERE id = $1 FOR UPDATE`, input.sourceId);
      const source = await src.load(tx, input.sourceId);
      if (!source) return notFound();
      try {
        assertPropertyContextMatch(source.propertyId, contextPropertyId);
      } catch (error) {
        if (error instanceof PropertyMismatchError) return notFound();
        throw error;
      }
      if (!(await mayPost(auth, src, source.propertyId))) {
        await recordDeniedAuditEvent(auth.tenantId, { action: "room_charge.denied", resourceType: "room_charge", resourceId: source.id, propertyId: source.propertyId, businessUnitId: src.businessUnitId, metadata: { action: "post" } });
        return notFound(); // another outlet's sale is not disclosed
      }
      if (src.notChargeable.includes(source.status)) return fail("SOURCE_NOT_CHARGEABLE", `A ${source.status.toLowerCase()} sale cannot be charged to a room.`, 409, { sourceStatus: source.status });
      const settled = await tx.payment.count({ where: { referenceType: input.sourceType, referenceId: source.id, status: { in: ["COMPLETED", "PENDING"] } } });
      if (settled > 0) return fail("SOURCE_ALREADY_SETTLED", "This sale already has a payment against it; it cannot also be charged to a room.", 409);
      if (source.total.lte(0)) return fail("NOTHING_TO_CHARGE", "This sale has no chargeable amount.", 409);

      const live = await tx.roomChargePosting.findFirst({ where: { tenantId: auth.tenantId, sourceType: input.sourceType, sourceId: source.id, status: "POSTED" } });
      const stay = await resolveChargeableStay(tx, { tenantId: auth.tenantId, propertyId: source.propertyId, reservationId: input.reservationId, roomId: input.roomId });
      if (live) {
        // Already charged: to this stay -> that is the answer (idempotent by sale); to another -> never silently move it.
        if (live.reservationId === stay.id) return { created: false as const, posting: present(live, { folioLineMatches: await folioLineMatches(tx, auth.tenantId, live) }) };
        return fail("ALREADY_CHARGED_TO_OTHER_STAY", "This sale is already charged to a different stay. Reverse that charge first.", 409);
      }
      if (source.reservationId && source.reservationId !== stay.id) return fail("CHARGE_TARGET_MISMATCH", "This sale is already linked to a different stay. Reverse that link first.", 409);

      await tx.$executeRawUnsafe(`UPDATE ${src.table} SET "reservationId" = $1, "roomId" = COALESCE("roomId", $2) WHERE id = $3`, stay.id, stay.roomId, source.id);
      const posting = await tx.roomChargePosting.create({
        data: {
          tenantId: auth.tenantId, propertyId: source.propertyId, businessUnitId: src.businessUnitId, sourceType: input.sourceType, sourceId: source.id, reservationId: stay.id, roomId: stay.roomId,
          amount: source.total, idempotencyKey: key, origin: "POSTED", postedByUserId: auth.userId,
        },
      });
      await recordAuditEvent(tx, auth.tenantId, {
        action: "room_charge.posted", resourceType: "room_charge", resourceId: posting.id, propertyId: posting.propertyId, businessUnitId: posting.businessUnitId,
        metadata: { sourceType: posting.sourceType, sourceId: posting.sourceId, reservationId: posting.reservationId, amount: posting.amount.toFixed(2) },
      });
      return { created: true as const, posting: present(posting, { folioLineMatches: await folioLineMatches(tx, auth.tenantId, posting) }) };
    });
  } catch (error) {
    // A concurrent identical request won the idempotency key: this caller gets the same posting.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const again = await withTenant(auth.tenantId, (tx) => tx.roomChargePosting.findFirst({ where: { tenantId: auth.tenantId, OR: [{ idempotencyKey: key }, { sourceType: input.sourceType, sourceId: input.sourceId, status: "POSTED" }] } }));
      if (again && again.sourceType === input.sourceType && again.sourceId === input.sourceId) return { created: false as const, posting: present(again) };
      return fail("IDEMPOTENCY_KEY_REUSED", "That idempotency key was already used.", 409);
    }
    throw error;
  }
}

// Called inside an order-creation transaction that has just linked a NEW order to a stay: records the link so every charge is
// accounted for in one place. Idempotent per order; amounts are those of the order as created.
export async function adoptNewOrderCharge(tx: Tx, a: { tenantId: string; sourceType: string; sourceId: string; stay: ChargeableStay; actorUserId: string | null }): Promise<void> {
  const src = SOURCES[a.sourceType];
  if (!src) return;
  const source = await src.load(tx, a.sourceId);
  if (!source) return;
  const exists = await tx.roomChargePosting.findFirst({ where: { tenantId: a.tenantId, sourceType: a.sourceType, sourceId: a.sourceId, status: "POSTED" }, select: { id: true } });
  if (exists) return;
  const posting = await tx.roomChargePosting.create({
    data: {
      tenantId: a.tenantId, propertyId: source.propertyId, businessUnitId: src.businessUnitId, sourceType: a.sourceType, sourceId: a.sourceId, reservationId: a.stay.id, roomId: a.stay.roomId,
      amount: source.total, idempotencyKey: `order:${a.sourceType}:${a.sourceId}`, origin: "CREATED_WITH_ORDER", postedByUserId: a.actorUserId ?? "system",
    },
  });
  await recordAuditEvent(tx, a.tenantId, {
    action: "room_charge.posted", resourceType: "room_charge", resourceId: posting.id, propertyId: posting.propertyId, businessUnitId: posting.businessUnitId,
    metadata: { sourceType: posting.sourceType, sourceId: posting.sourceId, reservationId: posting.reservationId, amount: posting.amount.toFixed(2), origin: "CREATED_WITH_ORDER" },
  });
}

// ----------------------------------------------------------------------------------------------- reverse
export async function reverseRoomCharge(auth: AuthContext, contextPropertyId: string | undefined, postingId: string, reason: string) {
  const why = reason?.trim() ?? "";
  if (why.length < 3 || why.length > 300) return fail("REASON_REQUIRED", "Say why the charge is being reversed (3-300 characters).", 400);
  return withTenant(auth.tenantId, async (tx) => {
    const notFound = () => fail("ROOM_CHARGE_NOT_FOUND", "Room charge not found.", 404);
    const p = await tx.roomChargePosting.findUnique({ where: { id: postingId } });
    if (!p) return notFound();
    try {
      assertPropertyContextMatch(p.propertyId, contextPropertyId);
    } catch (error) {
      if (error instanceof PropertyMismatchError) return notFound();
      throw error;
    }
    const src = SOURCES[p.sourceType];
    if (!src || !(await mayReverse(auth, src, p.propertyId))) {
      await recordDeniedAuditEvent(auth.tenantId, { action: "room_charge.denied", resourceType: "room_charge", resourceId: p.id, propertyId: p.propertyId, businessUnitId: p.businessUnitId, metadata: { action: "reverse" } });
      return notFound();
    }
    if (p.status === "REVERSED") return fail("ALREADY_REVERSED", "This charge has already been reversed.", 409);
    // Exclusive lock on the stay: the same lock checkout takes, so a reversal cannot slip past a closing folio.
    const stay = (await tx.$queryRaw<{ status: string }[]>`SELECT status FROM reservations WHERE id = ${p.reservationId} FOR UPDATE`)[0];
    if (!stay || stay.status !== "CHECKED_IN") return fail("STAY_CLOSED", "The stay is closed; a charge can no longer be undone here. It needs a folio correction.", 409, { stayStatus: stay?.status ?? null });
    await tx.$queryRawUnsafe(`SELECT id FROM ${src.table} WHERE id = $1 FOR UPDATE`, p.sourceId);
    // Only unlink if the sale is still pointing at THIS stay (it cannot have been re-pointed while the posting was live).
    await tx.$executeRawUnsafe(`UPDATE ${src.table} SET "reservationId" = NULL WHERE id = $1 AND "reservationId" = $2`, p.sourceId, p.reservationId);
    const swapped = await tx.roomChargePosting.updateMany({ where: { id: p.id, status: "POSTED" }, data: { status: "REVERSED", reversedAt: new Date(), reversedByUserId: auth.userId, reversalReason: why } });
    if (swapped.count === 0) return fail("ALREADY_REVERSED", "This charge has already been reversed.", 409);
    const after = await tx.roomChargePosting.findUniqueOrThrow({ where: { id: p.id } });
    await recordAuditEvent(tx, auth.tenantId, {
      action: "room_charge.reversed", resourceType: "room_charge", resourceId: p.id, propertyId: p.propertyId, businessUnitId: p.businessUnitId, reason: why,
      metadata: { sourceType: p.sourceType, sourceId: p.sourceId, reservationId: p.reservationId, amount: p.amount.toFixed(2) },
    });
    return present(after);
  });
}

// ----------------------------------------------------------------------------------------------- read
export async function listRoomCharges(auth: AuthContext, contextPropertyId: string | undefined, q: { reservationId?: string; businessUnitId?: string; status?: string; limit?: number }) {
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 200);
  return withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.roomChargePosting.findMany({
      where: { ...(contextPropertyId ? { propertyId: contextPropertyId } : {}), ...(q.reservationId ? { reservationId: q.reservationId } : {}), ...(q.businessUnitId ? { businessUnitId: q.businessUnitId } : {}), ...(q.status ? { status: q.status } : {}) },
      orderBy: [{ postedAt: "desc" }, { id: "desc" }],
      take: 300,
    });
    const memo = new Map<string, boolean>();
    const items = [];
    for (const r of rows) {
      const src = SOURCES[r.sourceType];
      const k = `${r.propertyId}|${r.businessUnitId}`;
      let ok = memo.get(k);
      if (ok === undefined) memo.set(k, (ok = !!src && ((await mayPost(auth, src, r.propertyId)) || (await mayReverse(auth, src, r.propertyId)))));
      if (!ok) continue;
      const source = src ? await src.load(tx, r.sourceId) : null;
      items.push(present(r, { sourceStatus: source?.status ?? null }));
      if (items.length >= limit) break;
    }
    return { items };
  });
}

// What the cashier/waiter needs before charging: is there an eligible stay in this room, and whose is it.
export async function lookupChargeableRoom(auth: AuthContext, contextPropertyId: string | undefined, input: { roomId: string; sourceType: string }) {
  const src = SOURCES[input.sourceType];
  if (!src) return fail("SOURCE_NOT_SUPPORTED", `"${input.sourceType}" cannot be charged to a room yet.`, 400);
  return withTenant(auth.tenantId, async (tx) => {
    const room = await tx.room.findUnique({ where: { id: input.roomId }, select: { id: true, label: true, propertyId: true } });
    if (!room) return fail("ROOM_NOT_FOUND", "Room not found.", 404);
    try {
      assertPropertyContextMatch(room.propertyId, contextPropertyId);
    } catch (error) {
      if (error instanceof PropertyMismatchError) return fail("ROOM_NOT_FOUND", "Room not found.", 404);
      throw error;
    }
    if (!(await mayPost(auth, src, room.propertyId))) return fail("ROOM_NOT_FOUND", "Room not found.", 404);
    const stay = await tx.reservation.findFirst({ where: { roomId: room.id, propertyId: room.propertyId, status: "CHECKED_IN" }, orderBy: { checkIn: "desc" }, select: { id: true, guest: { select: { name: true } } } });
    return { roomId: room.id, roomLabel: room.label, eligible: !!stay, reservationId: stay?.id ?? null, guestName: stay?.guest?.name ?? null };
  });
}
