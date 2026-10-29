import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent, recordDeniedAuditEvent } from "../../shared/audit/auditLog.js";
import { assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import type { AuthContext } from "../auth/authMiddleware.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";
import { makeBusinessDateResolver } from "../businessDate/businessDateService.js";

// P2-04 - the ONE receipt service for every payment-capable Business Unit. A receipt is an immutable snapshot certifying a
// single COMPLETED payment; a later refund adds a linked REFUND_NOTE and never edits the original. It is a payment receipt,
// NOT a fiscal (KRA eTIMS) invoice, and says so. Nothing is invented: tax/discount/service figures are those already recorded
// on the payment; there is no tax number, rate or customer detail unless the payment itself carries it.

export class ReceiptError extends Error {
  constructor(public readonly code: string, message: string, public readonly status: number, public readonly details?: Record<string, unknown>) {
    super(message);
  }
}
const fail = (code: string, message: string, status: number, details?: Record<string, unknown>): never => {
  throw new ReceiptError(code, message, status, details);
};

type Tx = Prisma.TransactionClient;
const money = (d: Prisma.Decimal | null | undefined) => (d ?? new Prisma.Decimal(0)).toFixed(2);
// No per-payment currency exists in the data model. Every payment today is created in the platform's single operating currency
// (the gateway boundary defaults to KES), so the receipt states that, and says where it came from.
const CURRENCY = "KES";

// ----------------------------------------------------------------------------------------------- authorization
// Evaluated against the PAYMENT's own property and Business Unit by the scope-aware resolver. The default path is the unit's own
// collection key (whoever takes payment at an outlet may issue/see/reprint that outlet's receipts - and ONLY that outlet's);
// `payments.refund` (cross-unit financial oversight, GM/Accounting) sees every unit's receipts at its branch; the explicit
// receipts.* keys exist for deliberate grants. A receptionist's `payments` key is the ACCOMMODATION collection key only.
export const RECEIPT_COLLECT_KEY: Readonly<Record<string, Resource>> = {
  accommodation: "payments",
  restaurant: "restaurant.orders.settle",
  bar: "bar.orders.settle",
  coffee_shop: "coffeeShop.orders.settle",
  spa: "spa.appointments.manage",
  gym: "gym.members.manage",
  conference_events: "conferenceEvents.bookings.manage",
  laundry_services: "laundryServices.orders.manage",
  pool_recreation: "poolRecreation.bookings.manage",
  transportation: "transportation.bookings.manage",
};

async function mayDo(auth: AuthContext, scope: { propertyId: string; businessUnitId: string }, explicit: Resource): Promise<boolean> {
  const record = { businessUnitId: scope.businessUnitId };
  const collect = RECEIPT_COLLECT_KEY[scope.businessUnitId];
  if (collect && (await hasPermissionInContext(auth, scope.propertyId, collect, record))) return true;
  if (await hasPermissionInContext(auth, scope.propertyId, "payments.refund", record)) return true;
  return hasPermissionInContext(auth, scope.propertyId, explicit, record);
}
const mayView = (a: AuthContext, s: { propertyId: string; businessUnitId: string }) => mayDo(a, s, "receipts.view");
const mayIssue = (a: AuthContext, s: { propertyId: string; businessUnitId: string }) => mayDo(a, s, "receipts.issue");
const mayReprint = (a: AuthContext, s: { propertyId: string; businessUnitId: string }) => mayDo(a, s, "receipts.reprint");

// ----------------------------------------------------------------------------------------------- snapshot content
async function describePayment(tx: Tx, p: Prisma.PaymentGetPayload<object>) {
  type Line = { description: string; quantity: number | null; unitPrice: string | null; lineTotal: string | null };
  const lines: Line[] = [];
  let description = `${p.businessUnitId.replace(/_/g, " ")} payment`;
  const add = (name: string, quantity: number, unit: Prisma.Decimal) => lines.push({ description: name, quantity, unitPrice: unit.toFixed(2), lineTotal: unit.times(quantity).toFixed(2) });
  try {
    if (p.referenceType === "kitchen_order" && p.referenceId) {
      const items = await tx.kitchenOrderItem.findMany({ where: { kitchenOrderId: p.referenceId, voidedAt: null }, include: { menuItem: { select: { name: true } } } });
      for (const i of items) add(i.comboName ?? i.menuItem?.name ?? "Item", i.quantity, i.unitPrice);
      description = "Restaurant order";
    } else if (p.referenceType === "bar_order" && p.referenceId) {
      const items = await tx.barOrderItem.findMany({ where: { barOrderId: p.referenceId, voidedAt: null }, include: { drink: { select: { name: true } } } });
      for (const i of items) add(i.comboName ?? i.drink?.name ?? "Item", i.quantity, i.unitPrice);
      description = "Bar order";
    } else if (p.referenceType === "coffee_shop_order" && p.referenceId) {
      const items = await tx.coffeeShopOrderItem.findMany({ where: { coffeeShopOrderId: p.referenceId, voidedAt: null }, include: { menuItem: { select: { name: true } } } });
      for (const i of items) add(i.comboName ?? i.menuItem?.name ?? "Item", i.quantity, i.unitPrice);
      description = "Coffee shop order";
    } else if (p.referenceType === "spa_appointment" && p.referenceId) {
      const a = await tx.spaAppointment.findUnique({ where: { id: p.referenceId }, include: { treatment: { select: { name: true } } } });
      if (a) add(a.treatment.name, 1, a.price);
      description = "Spa treatment";
    } else if (p.reservationId) {
      const r = await tx.reservation.findUnique({ where: { id: p.reservationId }, select: { checkIn: true, checkOut: true, room: { select: { label: true } } } });
      description = r ? `Accommodation - room ${r.room.label}, ${r.checkIn.toISOString().slice(0, 10)} to ${r.checkOut.toISOString().slice(0, 10)}` : "Accommodation payment";
    } else if (p.referenceType) {
      description = `${p.businessUnitId.replace(/_/g, " ")} payment (${p.referenceType.replace(/_/g, " ")})`;
    }
  } catch {
    // A description is context, never authority: if a source row cannot be read the receipt still certifies the payment.
  }
  return { description, lines };
}

async function buildSnapshot(tx: Tx, tenantId: string, p: Prisma.PaymentGetPayload<object>, kind: "RECEIPT" | "REFUND_NOTE", original: { receiptNumber: string; issuedAt: Date } | null) {
  const [tenant, property, staff, described] = await Promise.all([
    tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } }),
    tx.property.findUniqueOrThrow({ where: { id: p.propertyId }, select: { name: true, address: true, phone: true, email: true, timezone: true } }),
    p.receivedByStaffId ? tx.staff.findUnique({ where: { id: p.receivedByStaffId }, select: { fullName: true } }).catch(() => null) : Promise.resolve(null),
    describePayment(tx, p),
  ]);
  const resolve = await makeBusinessDateResolver(tx, tenantId, p.propertyId, new Date(p.createdAt.getTime() - 1), new Date(p.createdAt.getTime() + 1));
  const bd = resolve(p.createdAt);
  return {
    document: kind === "RECEIPT" ? "PAYMENT_RECEIPT" : "REFUND_NOTE",
    // Honest about what this is NOT.
    fiscal: { status: "NOT_A_FISCAL_DOCUMENT", note: "Payment receipt only. Not a KRA eTIMS tax invoice." },
    issuer: { organization: tenant.name, property: property.name, address: property.address ?? null, phone: property.phone ?? null, email: property.email ?? null },
    businessUnit: p.businessUnitId,
    payment: {
      id: p.id,
      method: p.method,
      providerReference: p.mpesaReceiptNumber ?? p.gatewayTxnReference ?? p.gatewayReference ?? null,
      paidAt: p.createdAt.toISOString(),
      // the property's operating date at the payment's own timestamp, derived from the rollover ledger (null before tracking)
      businessDate: bd.businessDate,
      businessDateBasis: bd.reason,
      receivedBy: staff ? staff.fullName : null,
    },
    currency: CURRENCY,
    currencyBasis: "PLATFORM_OPERATING_CURRENCY",
    description: described.description,
    lines: described.lines,
    // Figures exactly as recorded on the payment. No rate, no tax identifier, no recomputation.
    amounts: { subtotal: p.subtotal ? money(p.subtotal) : null, discount: money(p.discountAmount), tax: money(p.taxAmount), serviceCharge: money(p.serviceChargeAmount), total: money(p.amount) },
    taxNote: Number(p.taxAmount) > 0 ? "Tax amount as recorded on the transaction." : null,
    certifies: kind === "RECEIPT" ? "This receipt certifies the single payment above. It does not state the balance of any bill." : "This note records that the payment above was refunded.",
    refund: kind === "REFUND_NOTE" ? { refundedAt: p.refundedAt?.toISOString() ?? null, reason: p.refundReason ?? null, originalReceiptNumber: original?.receiptNumber ?? null, originalIssuedAt: original?.issuedAt.toISOString() ?? null } : null,
  };
}

// Gap-free per-property sequence: one atomic upsert that takes the row lock; rolled back with the receipt if anything fails.
async function nextSequence(tx: Tx, tenantId: string, propertyId: string): Promise<number> {
  const rows = await tx.$queryRaw<{ lastNumber: number }[]>`
    INSERT INTO receipt_sequences ("propertyId", "tenantId", "lastNumber") VALUES (${propertyId}, ${tenantId}, 1)
    ON CONFLICT ("propertyId") DO UPDATE SET "lastNumber" = receipt_sequences."lastNumber" + 1
    RETURNING "lastNumber"`;
  return rows[0].lastNumber;
}
const numberFor = (kind: "RECEIPT" | "REFUND_NOTE", seq: number) => `${kind === "RECEIPT" ? "RC" : "RN"}-${String(seq).padStart(6, "0")}`;

type ReceiptRow = Prisma.ReceiptGetPayload<object>;
export function presentReceipt(r: ReceiptRow, extra?: { paymentStatus?: string; refundNote?: { id: string; receiptNumber: string } | null; events?: { action: string; actorUserId: string | null; channel: string | null; createdAt: Date }[] }) {
  return {
    id: r.id,
    kind: r.kind,
    receiptNumber: r.receiptNumber,
    paymentId: r.paymentId,
    propertyId: r.propertyId,
    businessUnitId: r.businessUnitId,
    originalReceiptId: r.originalReceiptId,
    issuedAt: r.issuedAt,
    issuedByUserId: r.issuedByUserId,
    amount: r.amount.toFixed(2),
    currency: CURRENCY,
    method: r.method,
    snapshot: r.snapshot,
    ...(extra?.paymentStatus ? { paymentStatus: extra.paymentStatus } : {}),
    ...(extra && "refundNote" in extra ? { refundNote: extra.refundNote } : {}),
    ...(extra?.events ? { history: extra.events } : {}),
  };
}

// ----------------------------------------------------------------------------------------------- issue
// Idempotent: the first call creates the receipt (201 at the route), every later or concurrent call returns the same one.
export async function issueReceipt(auth: AuthContext, contextPropertyId: string | undefined, paymentId: string) {
  const payment = await withTenant(auth.tenantId, (tx) => tx.payment.findUnique({ where: { id: paymentId } }));
  const notFound = () => fail("PAYMENT_NOT_FOUND", "Payment not found.", 404);
  if (!payment) return notFound();
  try {
    assertPropertyContextMatch(payment.propertyId, contextPropertyId);
  } catch (error) {
    if (error instanceof PropertyMismatchError) return notFound();
    throw error;
  }
  if (!(await mayIssue(auth, payment))) {
    await recordDeniedAuditEvent(auth.tenantId, { action: "receipt.denied", resourceType: "receipt", resourceId: payment.id, propertyId: payment.propertyId, businessUnitId: payment.businessUnitId, metadata: { action: "issue" } });
    return notFound(); // existence of another outlet's payment is not disclosed
  }
  // A receipt certifies money that was actually received. Pending, failed (and never-completed refunded) payments get none.
  const alreadyReceipted = await withTenant(auth.tenantId, (tx) => tx.receipt.findUnique({ where: { paymentId_kind: { paymentId, kind: "RECEIPT" } } }));
  if (alreadyReceipted) return { created: false as const, receipt: presentReceipt(alreadyReceipted) };
  if (payment.status !== "COMPLETED") {
    return fail("RECEIPT_NOT_ELIGIBLE", payment.status === "PENDING" ? "The payment has not been confirmed yet, so it cannot be receipted." : `A ${payment.status.toLowerCase()} payment cannot be receipted.`, 409, { paymentStatus: payment.status });
  }
  try {
    return await withTenant(auth.tenantId, async (tx) => {
      const fresh = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
      if (fresh.status !== "COMPLETED") return fail("RECEIPT_NOT_ELIGIBLE", "The payment changed state; it can no longer be receipted.", 409, { paymentStatus: fresh.status });
      const snapshot = await buildSnapshot(tx, auth.tenantId, fresh, "RECEIPT", null);
      const seq = await nextSequence(tx, auth.tenantId, fresh.propertyId);
      const created = await tx.receipt.create({
        data: {
          tenantId: auth.tenantId, propertyId: fresh.propertyId, businessUnitId: fresh.businessUnitId, paymentId: fresh.id, kind: "RECEIPT",
          sequenceNumber: seq, receiptNumber: numberFor("RECEIPT", seq), issuedByUserId: auth.userId, amount: fresh.amount, method: fresh.method,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.receiptEvent.create({ data: { tenantId: auth.tenantId, receiptId: created.id, action: "ISSUED", actorUserId: auth.userId } });
      await recordAuditEvent(tx, auth.tenantId, {
        action: "receipt.issued", resourceType: "receipt", resourceId: created.id, propertyId: created.propertyId, businessUnitId: created.businessUnitId,
        metadata: { receiptNumber: created.receiptNumber, paymentId: fresh.id, amount: created.amount.toFixed(2) },
      });
      return { created: true as const, receipt: presentReceipt(created) };
    });
  } catch (error) {
    // A concurrent issuer won the unique (payment, kind) race: this caller simply gets the winner's receipt. The loser's
    // sequence increment rolled back with its transaction, so numbers stay gap-free.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await withTenant(auth.tenantId, (tx) => tx.receipt.findUniqueOrThrow({ where: { paymentId_kind: { paymentId, kind: "RECEIPT" } } }));
      return { created: false as const, receipt: presentReceipt(existing) };
    }
    throw error;
  }
}

// Called INSIDE the transaction that records a refund (completeLocalRefund and the cash void flows). If the payment had a
// receipt, a linked REFUND_NOTE is added in the same transaction; the original receipt is untouched. No receipt -> nothing.
export async function recordRefundNoteIfReceipted(tx: Tx, tenantId: string, paymentId: string, actorUserId: string | null): Promise<void> {
  const original = await tx.receipt.findUnique({ where: { paymentId_kind: { paymentId, kind: "RECEIPT" } } });
  if (!original) return;
  if (await tx.receipt.findUnique({ where: { paymentId_kind: { paymentId, kind: "REFUND_NOTE" } }, select: { id: true } })) return;
  const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
  const snapshot = await buildSnapshot(tx, tenantId, payment, "REFUND_NOTE", { receiptNumber: original.receiptNumber, issuedAt: original.issuedAt });
  const seq = await nextSequence(tx, tenantId, payment.propertyId);
  const note = await tx.receipt.create({
    data: {
      tenantId, propertyId: payment.propertyId, businessUnitId: payment.businessUnitId, paymentId, kind: "REFUND_NOTE", sequenceNumber: seq, receiptNumber: numberFor("REFUND_NOTE", seq),
      originalReceiptId: original.id, issuedByUserId: actorUserId, amount: payment.amount, method: payment.method, snapshot: snapshot as unknown as Prisma.InputJsonValue,
    },
  });
  await tx.receiptEvent.create({ data: { tenantId, receiptId: note.id, action: "ISSUED", actorUserId } });
  await recordAuditEvent(tx, tenantId, {
    action: "receipt.refund_note_issued", resourceType: "receipt", resourceId: note.id, propertyId: note.propertyId, businessUnitId: note.businessUnitId,
    metadata: { receiptNumber: note.receiptNumber, originalReceiptNumber: original.receiptNumber, paymentId },
  });
}

// ----------------------------------------------------------------------------------------------- read
async function loadAuthorized(auth: AuthContext, tx: Tx, id: string, contextPropertyId: string | undefined, check: typeof mayView) {
  const r = await tx.receipt.findUnique({ where: { id } });
  const notFound = () => fail("RECEIPT_NOT_FOUND", "Receipt not found.", 404);
  if (!r) return notFound();
  try {
    assertPropertyContextMatch(r.propertyId, contextPropertyId);
  } catch (error) {
    if (error instanceof PropertyMismatchError) return notFound();
    throw error;
  }
  if (!(await check(auth, r))) {
    await recordDeniedAuditEvent(auth.tenantId, { action: "receipt.denied", resourceType: "receipt", resourceId: r.id, propertyId: r.propertyId, businessUnitId: r.businessUnitId, metadata: { action: "access" } });
    return notFound();
  }
  return r;
}

export async function getReceipt(auth: AuthContext, id: string, contextPropertyId: string | undefined) {
  return withTenant(auth.tenantId, async (tx) => {
    const r = await loadAuthorized(auth, tx, id, contextPropertyId, mayView);
    const [payment, note, events] = await Promise.all([
      tx.payment.findUniqueOrThrow({ where: { id: r.paymentId }, select: { status: true } }),
      r.kind === "RECEIPT" ? tx.receipt.findUnique({ where: { paymentId_kind: { paymentId: r.paymentId, kind: "REFUND_NOTE" } }, select: { id: true, receiptNumber: true } }) : Promise.resolve(null),
      tx.receiptEvent.findMany({ where: { receiptId: r.id }, orderBy: { createdAt: "asc" } }),
    ]);
    return presentReceipt(r, { paymentStatus: payment.status, refundNote: note, events });
  });
}

export async function getReceiptForPayment(auth: AuthContext, paymentId: string, contextPropertyId: string | undefined) {
  const found = await withTenant(auth.tenantId, (tx) => tx.receipt.findUnique({ where: { paymentId_kind: { paymentId, kind: "RECEIPT" } }, select: { id: true } }));
  if (!found) return fail("RECEIPT_NOT_FOUND", "No receipt has been issued for that payment.", 404);
  return getReceipt(auth, found.id, contextPropertyId);
}

export async function listReceipts(auth: AuthContext, contextPropertyId: string | undefined, q: { businessUnitId?: string; kind?: string; from?: Date; to?: Date; cursor?: string; limit?: number }) {
  const limit = Math.min(Math.max(q.limit ?? 30, 1), 100);
  return withTenant(auth.tenantId, async (tx) => {
    const items: ReceiptRow[] = [];
    const memo = new Map<string, boolean>();
    let cursor = q.cursor;
    let exhausted = false;
    scan: for (let batch = 0; batch < 5; batch++) {
      const rows = await tx.receipt.findMany({
        where: {
          ...(contextPropertyId ? { propertyId: contextPropertyId } : {}),
          ...(q.businessUnitId ? { businessUnitId: q.businessUnitId } : {}),
          ...(q.kind ? { kind: q.kind } : {}),
          ...(q.from || q.to ? { issuedAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) } } : {}),
        },
        orderBy: [{ issuedAt: "desc" }, { id: "desc" }],
        take: 100,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const r of rows) {
        if (items.length >= limit) break scan;
        cursor = r.id;
        const key = `${r.propertyId}|${r.businessUnitId}`;
        let ok = memo.get(key);
        if (ok === undefined) memo.set(key, (ok = await mayView(auth, r)));
        if (ok) items.push(r);
      }
      if (rows.length < 100) {
        exhausted = true;
        break;
      }
    }
    return { items: items.map((r) => presentReceipt(r)), nextCursor: exhausted ? null : cursor ?? null };
  });
}

// ----------------------------------------------------------------------------------------------- print / reprint
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderPrintable(r: ReceiptRow, reprintNumber: number): string {
  const s = r.snapshot as any;
  const lines: any[] = s.lines ?? [];
  const row = (label: string, value: string, strong = false) => `<tr><td>${esc(label)}</td><td class="r">${strong ? "<b>" : ""}${esc(value)}${strong ? "</b>" : ""}</td></tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(r.receiptNumber)}</title>
<style>body{font:14px/1.4 system-ui,sans-serif;max-width:340px;margin:12px auto;padding:0 12px;color:#111}h1{font-size:16px;margin:0}small,.muted{color:#555}table{width:100%;border-collapse:collapse}td{padding:2px 0;vertical-align:top}.r{text-align:right}hr{border:0;border-top:1px dashed #888;margin:8px 0}.tag{display:inline-block;border:1px solid #111;padding:0 6px;font-size:12px}@media print{body{margin:0}}</style></head><body>
<h1>${esc(s.issuer?.organization)}</h1><div class="muted">${esc(s.issuer?.property)}${s.issuer?.address ? "<br>" + esc(s.issuer.address) : ""}${s.issuer?.phone ? "<br>" + esc(s.issuer.phone) : ""}</div><hr>
<div><b>${r.kind === "RECEIPT" ? "PAYMENT RECEIPT" : "REFUND NOTE"}</b> ${reprintNumber > 0 ? `<span class="tag">REPRINT ${reprintNumber}</span>` : ""}</div>
<table>${row("Number", r.receiptNumber)}${row("Issued", r.issuedAt.toISOString().replace("T", " ").slice(0, 16) + " UTC")}${row("Paid", String(s.payment?.paidAt ?? "").replace("T", " ").slice(0, 16) + " UTC")}${s.payment?.businessDate ? row("Business date", s.payment.businessDate) : ""}${row("Outlet", String(s.businessUnit).replace(/_/g, " "))}${s.payment?.receivedBy ? row("Served by", s.payment.receivedBy) : ""}</table><hr>
<div>${esc(s.description)}</div>
<table>${lines.map((l) => `<tr><td>${esc(l.quantity ?? "")} x ${esc(l.description)}</td><td class="r">${esc(l.lineTotal ?? "")}</td></tr>`).join("")}</table><hr>
<table>${s.amounts?.subtotal ? row("Subtotal", s.amounts.subtotal) : ""}${Number(s.amounts?.discount) > 0 ? row("Discount", "-" + s.amounts.discount) : ""}${Number(s.amounts?.serviceCharge) > 0 ? row("Service charge", s.amounts.serviceCharge) : ""}${Number(s.amounts?.tax) > 0 ? row("Tax (as recorded)", s.amounts.tax) : ""}${row(`${r.kind === "RECEIPT" ? "Paid" : "Refunded"} (${s.currency})`, s.amounts?.total, true)}${row("Method", String(s.payment?.method))}${s.payment?.providerReference ? row("Provider ref", s.payment.providerReference) : ""}</table>
${s.refund ? `<hr><div class="muted">Refund of receipt ${esc(s.refund.originalReceiptNumber)}${s.refund.reason ? " - " + esc(s.refund.reason) : ""}</div>` : ""}
<hr><small class="muted">${esc(s.certifies)}<br>${esc(s.fiscal?.note)}</small></body></html>`;
}

export async function reprintReceipt(auth: AuthContext, id: string, contextPropertyId: string | undefined, channel: "PRINT" | "DOWNLOAD") {
  return withTenant(auth.tenantId, async (tx) => {
    const r = await loadAuthorized(auth, tx, id, contextPropertyId, mayReprint);
    const prior = await tx.receiptEvent.count({ where: { receiptId: r.id, action: { in: ["PRINTED", "REPRINTED", "DOWNLOADED"] } } });
    // The first print of a receipt is an ordinary print; every later one is recorded as a REPRINT (who, when, how).
    const action = channel === "DOWNLOAD" ? "DOWNLOADED" : prior === 0 ? "PRINTED" : "REPRINTED";
    await tx.receiptEvent.create({ data: { tenantId: auth.tenantId, receiptId: r.id, action, actorUserId: auth.userId, channel } });
    if (action === "REPRINTED") {
      await recordAuditEvent(tx, auth.tenantId, { action: "receipt.reprinted", resourceType: "receipt", resourceId: r.id, propertyId: r.propertyId, businessUnitId: r.businessUnitId, metadata: { receiptNumber: r.receiptNumber, channel, copy: prior + 1 } });
    }
    return { html: renderPrintable(r, prior), receiptNumber: r.receiptNumber, copy: prior + 1, action };
  });
}

// Viewing a printable without recording a print (preview).
export async function previewReceipt(auth: AuthContext, id: string, contextPropertyId: string | undefined) {
  return withTenant(auth.tenantId, async (tx) => {
    const r = await loadAuthorized(auth, tx, id, contextPropertyId, mayView);
    const prior = await tx.receiptEvent.count({ where: { receiptId: r.id, action: { in: ["PRINTED", "REPRINTED", "DOWNLOADED"] } } });
    return { html: renderPrintable(r, 0), receiptNumber: r.receiptNumber };
  });
}
