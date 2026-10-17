import { api } from "./client";

// WP-8B — read-only audit log client. There are no create/update/delete
// calls: the backend exposes none, and the table is append-only.

export type AuditActorType = "STAFF_USER" | "GUEST" | "PUBLIC" | "SYSTEM" | "PAYMENT_PROVIDER";
export type AuditOutcome = "SUCCESS" | "DENIED" | "FAILED";

export interface AuditChange {
  field: string;
  from?: unknown;
  to?: unknown;
  redacted?: true;
}

export interface AuditLogEntry {
  id: string;
  createdAt: string;
  action: string;
  actionLabel: string;
  outcome: AuditOutcome;
  resourceType: string;
  resourceId: string | null;
  propertyId: string | null;
  propertyName: string | null;
  businessUnitId: string | null;
  actor: {
    type: AuditActorType;
    userId: string | null;
    staffId: string | null;
    name: string | null;
    role: string | null;
    label: string | null;
  };
  changes: AuditChange[] | null;
  metadata: Record<string, unknown> | null;
  reason: string | null;
  requestId: string | null;
}

export interface AuditLogPage {
  items: AuditLogEntry[];
  nextCursor: string | null;
  scope: "TENANT" | "PROPERTY";
}

export interface AuditCatalog {
  actions: { action: string; label: string; category: string }[];
  categories: string[];
  resourceTypes: string[];
  actorTypes: AuditActorType[];
  outcomes: AuditOutcome[];
}

export interface AuditLogQuery {
  from?: string;
  to?: string;
  action?: string;
  category?: string;
  resourceType?: string;
  actorType?: AuditActorType;
  outcome?: AuditOutcome;
  cursor?: string;
  limit?: number;
}

export function getAuditCatalog() {
  return api.get<AuditCatalog>("/audit-logs/catalog");
}

// The property scope comes from the x-property-id header the client already
// sends (and, for branch-restricted staff, is forced server-side regardless).
export function listAuditLogs(query: AuditLogQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const qs = params.toString();
  return api.get<AuditLogPage>(qs ? `/audit-logs?${qs}` : "/audit-logs");
}
