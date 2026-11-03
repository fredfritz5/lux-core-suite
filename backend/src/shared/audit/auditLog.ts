import type { Prisma } from "@prisma/client";
import { withTenant } from "../db/tenantContext.js";
import { getRequestContext } from "./requestContext.js";

// WP-8B — tenant-isolated, append-only operational audit log.
//
// Guarantees (see migration 20261016120000_wp8b_audit_log_and_payment_receiver):
//   * Tenant isolation: audit_logs is FORCE ROW LEVEL SECURITY; app_user can
//     only SELECT rows of the tenant set by withTenant, and can only INSERT
//     rows whose tenantId equals that same tenant.
//   * Append-only for the application: app_user holds SELECT + INSERT only
//     (no UPDATE/DELETE/TRUNCATE), there is no UPDATE/DELETE RLS policy, and a
//     trigger rejects UPDATE/DELETE/TRUNCATE for every role that does not
//     first disable it. createdAt is stamped by the database at insert, so
//     the application cannot backdate an entry.
//   * NOT cryptographic tamper-evidence. The table owner (the migration role)
//     or a database superuser can still disable the trigger and alter rows.
//     Nothing here hashes or chains entries.
//
// Transaction policy:
//   * recordAuditEvent runs INSIDE the caller's business transaction. The
//     mutation and its audit row commit together or not at all: a rolled-back
//     mutation leaves no "success" row, and a failed audit insert rolls the
//     mutation back (fail closed). Audit-write failures are never swallowed on
//     this path.
//   * recordDeniedAuditEvent is for attempts that were refused: there is no
//     business transaction to join (it never commits), so the denial is
//     written in its own short transaction AFTER the refusal is decided. If
//     that write fails, the refusal still stands (the safe outcome) and the
//     failure is logged loudly to stderr; it is not silently dropped.

export type AuditActorType = "STAFF_USER" | "GUEST" | "PUBLIC" | "SYSTEM" | "PAYMENT_PROVIDER";
export type AuditOutcome = "SUCCESS" | "DENIED" | "FAILED";

// The event catalogue. Adding an action is a code change, never free text
// from a request. `category` drives the viewer's filter; `label` is display.
export const AUDIT_ACTIONS = {
  "staff.created": { category: "staff_access", label: "Staff record created" },
  "staff.updated": { category: "staff_access", label: "Staff record changed" },
  "staff.employment_status.changed": { category: "staff_access", label: "Employment status changed" },
  "staff.access.granted": { category: "staff_access", label: "System access granted" },
  "staff.access.grant_denied": { category: "staff_access", label: "System access grant refused" },
  "staff.removal.denied": { category: "staff_access", label: "Staff removal refused" },
  "staff.role.assigned": { category: "staff_access", label: "Additional role assigned" },
  "staff.role.revoked": { category: "staff_access", label: "Role assignment revoked" },
  "staff.role.primary_changed": { category: "staff_access", label: "Primary role changed" },
  "staff.role.assign_denied": { category: "staff_access", label: "Role assignment refused" },
  "role.template.applied": { category: "staff_access", label: "Role template applied" },
  "cashier_session.opened": { category: "payments", label: "Cashier session opened" },
  "cashier_session.open_denied": { category: "payments", label: "Cashier session open refused" },
  "cashier_session.closed": { category: "payments", label: "Cashier session closed" },
  "cashier_session.supervisor_closed": { category: "payments", label: "Cashier session closed by a supervisor" },
  "cashier_session.discrepancy_reviewed": { category: "payments", label: "Cashier discrepancy reviewed" },
  "approval.requested": { category: "approvals", label: "Approval requested" },
  "approval.request_denied": { category: "approvals", label: "Approval request refused" },
  "approval.approved": { category: "approvals", label: "Approval granted" },
  "approval.rejected": { category: "approvals", label: "Approval rejected" },
  "approval.cancelled": { category: "approvals", label: "Approval request cancelled" },
  "approval.expired": { category: "approvals", label: "Approval request expired" },
  "approval.decision_denied": { category: "approvals", label: "Approval decision refused" },
  "approval.executed": { category: "approvals", label: "Approved operation executed" },
  "approval.execution_failed": { category: "approvals", label: "Approved operation failed" },
  "approval.execution_denied": { category: "approvals", label: "Approved operation refused" },
  "approval_policy.created": { category: "approvals", label: "Approval policy created" },
  "approval_policy.updated": { category: "approvals", label: "Approval policy changed" },
  "role.created": { category: "staff_access", label: "Custom role created" },
  "role.permissions.updated": { category: "staff_access", label: "Role permissions changed" },
  // P1 — Owner role administration (rename / delete an unused custom role).
  "role.updated": { category: "staff_access", label: "Custom role renamed" },
  "role.deleted": { category: "staff_access", label: "Custom role deleted" },
  // P1 — branch (property) and Business Unit administration.
  "property.created": { category: "organization", label: "Branch created" },
  "property.updated": { category: "organization", label: "Branch details changed" },
  "property.deleted": { category: "organization", label: "Branch deleted" },
  "business_unit.installed": { category: "organization", label: "Business Unit activated" },
  "business_unit.status_changed": { category: "organization", label: "Business Unit status changed" },
  "payment.cash_recorded": { category: "payments", label: "Cash payment recorded" },
  "payment.gateway_initiated": { category: "payments", label: "Card / M-Pesa payment started" },
  "payment.status_changed": { category: "payments", label: "Payment status changed" },
  "payment.refunded": { category: "payments", label: "Payment refunded" },
  "payment.refund_denied": { category: "payments", label: "Refund refused" },
  "payment.refund_pending": { category: "payments", label: "Refund sent to provider, not yet confirmed" },
  "payment.refund_outcome_uncertain": { category: "payments", label: "Refund outcome unknown (provider)" },
  "approval.reconciled": { category: "approvals", label: "Approval execution reconciled" },
  "business_date.timezone_set": { category: "operations", label: "Property timezone set" },
  "business_date.initialized": { category: "operations", label: "Business date started" },
  "business_date.advanced": { category: "operations", label: "Business date advanced" },
  "business_date.close_blocked": { category: "operations", label: "Business date advance blocked" },
  "reservation.amended": { category: "accommodation", label: "Reservation dates changed" },
  "room_charge.posted": { category: "payments", label: "Charged to room" },
  "room_charge.reversed": { category: "payments", label: "Room charge reversed" },
  "room_charge.denied": { category: "payments", label: "Room charge refused" },
  "receipt.issued": { category: "payments", label: "Receipt issued" },
  "receipt.refund_note_issued": { category: "payments", label: "Refund note issued" },
  "receipt.reprinted": { category: "payments", label: "Receipt reprinted" },
  "receipt.denied": { category: "payments", label: "Receipt access refused" },
  "business_date.denied": { category: "operations", label: "Business date action refused" },
  "guest.created": { category: "guests", label: "Guest created" },
  "guest.updated": { category: "guests", label: "Guest profile changed" },
  "guest.portal.activated": { category: "guests", label: "Guest portal activated" },
  "guest.portal.deactivated": { category: "guests", label: "Guest portal deactivated" },
  // P2 Package 1 (A1/A2) — accommodation operating models and inventory.
  "accommodation.model.activated": { category: "accommodation", label: "Accommodation model activated" },
  "accommodation.model.disabled": { category: "accommodation", label: "Accommodation model disabled" },
  "accommodation.model.settings_changed": { category: "accommodation", label: "Accommodation model settings changed" },
  "accommodation.model.override_cleared": { category: "accommodation", label: "Accommodation branch model override cleared" },
  "building.created": { category: "accommodation", label: "Building created" },
  "building.updated": { category: "accommodation", label: "Building details changed" },
  "building.deactivated": { category: "accommodation", label: "Building deactivated" },
  "building.reactivated": { category: "accommodation", label: "Building reactivated" },
  "unit.created": { category: "accommodation", label: "Unit created" },
  "unit.updated": { category: "accommodation", label: "Unit changed" },
  "unit.eligibility_changed": { category: "accommodation", label: "Unit eligible models changed" },
  // P2 Package 1 (A3a) — occupancy holds and blocks.
  "inventory_hold.created": { category: "accommodation", label: "Unit hold placed" },
  "inventory_hold.released": { category: "accommodation", label: "Unit hold released" },
  "inventory_hold.converted": { category: "accommodation", label: "Unit hold converted to reservation" },
  "inventory_block.created": { category: "accommodation", label: "Unit block created" },
  "inventory_block.released": { category: "accommodation", label: "Unit block completed" },
  "inventory_block.cancelled": { category: "accommodation", label: "Unit block cancelled" },
  "accommodation.rate_plan.created": { category: "accommodation", label: "Accommodation rate plan created" },
  "accommodation.rate_plan.updated": { category: "accommodation", label: "Accommodation rate plan changed" },
  "accommodation.rate_plan.activated": { category: "accommodation", label: "Accommodation rate plan activated" },
  "accommodation.rate_plan.archived": { category: "accommodation", label: "Accommodation rate plan archived" },
  "accommodation.rate_price.changed": { category: "accommodation", label: "Accommodation rate calendar changed" },
  "accommodation.commercial_policy.created": { category: "accommodation", label: "Commercial policy version created" },
  "accommodation.commercial_policy.activated": { category: "accommodation", label: "Commercial policy activated" },
  "accommodation.commercial_policy.archived": { category: "accommodation", label: "Commercial policy archived" },
  "accommodation.channel.mapping.changed": { category: "accommodation", label: "Channel model and rate mapping changed" },
  "accommodation.channel_event.reviewed": { category: "accommodation", label: "Channel event review updated" },
  "accommodation.quote.created": { category: "accommodation", label: "Accommodation quote generated" },
  "accommodation.quote.agreed_price": { category: "accommodation", label: "Agreed price set on a quote" },
  "reservation.pricing.accepted": { category: "accommodation", label: "Reservation pricing accepted" },
  // UX-5 / Import-II — room types now have a shared service (manual and
  // import paths), and a confirmed import is itself an auditable event.
  "room_type.created": { category: "accommodation", label: "Room type created" },
  "import.confirmed": { category: "organization", label: "Data import confirmed" },
  "import.completed": { category: "organization", label: "Data import finished" },
  "accommodation.quick_setup": { category: "accommodation", label: "Units added through quick setup" },
} as const;

export type AuditAction = keyof typeof AUDIT_ACTIONS;

export const AUDIT_RESOURCE_TYPES = [
  "staff",
  "role",
  "payment",
  "guest",
  "property",
  "business_unit",
  "accommodation_model",
  "building",
  "unit",
  "room_type",
  "import_job",
  "inventory_hold",
  "inventory_block",
  "rate_plan",
  "rate_price",
  "accommodation_quote",
  "commercial_policy",
  "channel_event",
  "channel",
  "cashier_session",
  "approval_request",
  "approval_policy",
  "business_date",
  "receipt",
  "room_charge",
  "reservation",
] as const;
export type AuditResourceType = (typeof AUDIT_RESOURCE_TYPES)[number];

export interface AuditActorInput {
  type: AuditActorType;
  userId?: string;
  staffId?: string;
  guestId?: string;
  role?: string;
  // Non-identity description for non-human actors, e.g. "razzo_pay".
  label?: string;
  sessionId?: string;
}

export interface AuditChange {
  field: string;
  from?: unknown;
  to?: unknown;
  // true when the values are deliberately not stored (only the fact that the
  // field changed is recorded).
  redacted?: true;
}

export interface AuditEventInput {
  action: AuditAction;
  resourceType: AuditResourceType;
  resourceId?: string | null;
  propertyId?: string | null;
  businessUnitId?: string | null;
  outcome?: AuditOutcome;
  changes?: AuditChange[];
  metadata?: Record<string, unknown>;
  reason?: string | null;
  // When omitted, the actor is the authenticated identity of the current
  // request (requestContext), or SYSTEM when there is none.
  actor?: AuditActorInput;
}

export class InvalidAuditActorError extends Error {}

interface ResolvedActor {
  actorType: AuditActorType;
  actorUserId: string | null;
  actorStaffId: string | null;
  actorGuestId: string | null;
  actorRole: string | null;
  actorLabel: string | null;
  sessionId: string | null;
}

async function staffIdForUser(tx: Prisma.TransactionClient, userId: string): Promise<string | null> {
  // Runs under the caller's withTenant transaction, so RLS confines it to the
  // tenant being written: a user of another tenant can never resolve here.
  const staff = await tx.staff.findFirst({ where: { userId }, select: { id: true } });
  return staff?.id ?? null;
}

// Mirrors the database CHECK constraint audit_logs_actor_shape_check: only a
// staff user carries user/staff identity, only a guest carries a guest id, and
// automated/provider/public actors carry no person identity at all.
function assertActorShape(actor: ResolvedActor): void {
  const { actorType, actorUserId, actorStaffId, actorGuestId } = actor;
  const ok =
    (actorType === "STAFF_USER" && actorUserId !== null && actorGuestId === null) ||
    (actorType === "GUEST" && actorGuestId !== null && actorUserId === null && actorStaffId === null) ||
    ((actorType === "SYSTEM" || actorType === "PUBLIC" || actorType === "PAYMENT_PROVIDER") &&
      actorUserId === null &&
      actorStaffId === null &&
      actorGuestId === null);
  if (!ok) throw new InvalidAuditActorError(`Invalid audit actor shape for ${actorType}`);
}

async function resolveActor(tx: Prisma.TransactionClient, tenantId: string, explicit?: AuditActorInput): Promise<ResolvedActor> {
  const ctx = getRequestContext();
  if (explicit) {
    const resolved: ResolvedActor = {
      actorType: explicit.type,
      actorUserId: explicit.userId ?? null,
      actorStaffId: explicit.staffId ?? null,
      actorGuestId: explicit.guestId ?? null,
      actorRole: explicit.role ?? null,
      actorLabel: explicit.label ?? null,
      sessionId: explicit.sessionId ?? null,
    };
    if (resolved.actorType === "STAFF_USER" && resolved.actorUserId && !resolved.actorStaffId) {
      resolved.actorStaffId = await staffIdForUser(tx, resolved.actorUserId);
    }
    // Fill role/session from the verified request context only when it is the
    // very same user (and tenant) the caller named.
    if (resolved.actorType === "STAFF_USER" && ctx?.staff && ctx.staff.tenantId === tenantId && ctx.staff.userId === resolved.actorUserId) {
      resolved.actorRole = resolved.actorRole ?? ctx.staff.role;
      resolved.sessionId = resolved.sessionId ?? ctx.staff.sessionId ?? null;
    }
    return resolved;
  }
  if (ctx?.staff && ctx.staff.tenantId === tenantId) {
    return {
      actorType: "STAFF_USER",
      actorUserId: ctx.staff.userId,
      actorStaffId: await staffIdForUser(tx, ctx.staff.userId),
      actorGuestId: null,
      actorRole: ctx.staff.role,
      actorLabel: null,
      sessionId: ctx.staff.sessionId ?? null,
    };
  }
  if (ctx?.guest && ctx.guest.tenantId === tenantId) {
    return {
      actorType: "GUEST",
      actorUserId: null,
      actorStaffId: null,
      actorGuestId: ctx.guest.guestId,
      actorRole: null,
      actorLabel: null,
      sessionId: null,
    };
  }
  // No authenticated human identity on this code path: an internal or
  // automated invocation. Recorded as such — never attributed to a person.
  return {
    actorType: "SYSTEM",
    actorUserId: null,
    actorStaffId: null,
    actorGuestId: null,
    actorRole: null,
    actorLabel: "internal",
    sessionId: null,
  };
}

function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

// Writes one audit row inside the caller's transaction. Must be called with a
// transaction client that withTenant has already scoped to tenantId (RLS
// rejects anything else). Throws on failure — see the transaction policy
// above.
export async function recordAuditEvent(tx: Prisma.TransactionClient, tenantId: string, event: AuditEventInput): Promise<void> {
  if (!(event.action in AUDIT_ACTIONS)) throw new Error(`Unknown audit action ${event.action}`);
  const actor = await resolveActor(tx, tenantId, event.actor);
  assertActorShape(actor);
  await tx.auditLog.create({
    data: {
      tenantId,
      propertyId: event.propertyId ?? null,
      businessUnitId: event.businessUnitId ?? null,
      ...actor,
      action: event.action,
      resourceType: event.resourceType,
      resourceId: event.resourceId ?? null,
      outcome: event.outcome ?? "SUCCESS",
      changes: event.changes && event.changes.length > 0 ? toJson(event.changes) : undefined,
      metadata: event.metadata ? toJson(event.metadata) : undefined,
      reason: event.reason ?? null,
      requestId: getRequestContext()?.requestId ?? null,
    },
  });
}

// For refused attempts (the business transaction never commits). Never turns
// a refusal into a success or into a 500; a failed write is logged loudly.
export async function recordDeniedAuditEvent(tenantId: string, event: AuditEventInput): Promise<boolean> {
  try {
    await withTenant(tenantId, (tx) => recordAuditEvent(tx, tenantId, { ...event, outcome: event.outcome ?? "DENIED" }));
    return true;
  } catch (error) {
    console.error(
      `[audit] CRITICAL: could not record denied-attempt audit event ${event.action} for tenant ${tenantId} (request ${getRequestContext()?.requestId ?? "none"}):`,
      error,
    );
    return false;
  }
}

// ---------------------------------------------------------------- redaction
//
// Audit payloads never hold complete contact details or identity numbers.
// Contact values are masked; names and free-text values of personal fields
// are recorded only as "changed" (redacted). Operational values (branch,
// role, business unit, status, amounts) are stored as-is.

export function maskEmail(value: string | null | undefined): string | null {
  if (!value) return null;
  const at = value.lastIndexOf("@");
  if (at <= 0) return "***";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const tld = dot >= 0 ? domain.slice(dot) : "";
  return `${local.charAt(0)}***@${domain.charAt(0)}***${tld}`;
}

export function maskPhone(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length <= 3) return "***";
  return `***${digits.slice(-3)}`;
}

export type FieldTreatment = "plain" | "email" | "phone" | "redact";

function normalize(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value === undefined) return null;
  return value;
}

function present(value: unknown, treatment: FieldTreatment): unknown {
  const v = normalize(value);
  if (treatment === "email") return maskEmail(v as string | null);
  if (treatment === "phone") return maskPhone(v as string | null);
  return v;
}

// Compares only the fields the caller actually asked to change, in the
// declared field order. Unlisted fields are never recorded.
export function summarizeChanges(
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
  fields: Record<string, FieldTreatment>,
): AuditChange[] {
  const changes: AuditChange[] = [];
  for (const [field, treatment] of Object.entries(fields)) {
    if (!(field in after) || after[field] === undefined) continue;
    const from = before ? normalize(before[field]) : null;
    const to = normalize(after[field]);
    if (before && JSON.stringify(from) === JSON.stringify(to)) continue;
    if (treatment === "redact") {
      changes.push({ field, redacted: true });
    } else {
      changes.push({ field, from: before ? present(from, treatment) : undefined, to: present(to, treatment) });
    }
  }
  return changes;
}
