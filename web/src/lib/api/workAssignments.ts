import { api } from "./client";
import type { WorkAssignment, WorkAssignmentStatus } from "./types";

// Phase 8 (owner rollup, 2026-08-31) — the first frontend consumer of
// GET /work-assignments (built Phase 3, backend-only until now). No
// propertyId param here: called unfiltered from the Owner rollup, which
// relies on the same "OWNER bypasses branch restriction" mechanism
// listProperties()/listInventoryItems() already do.
export function listWorkAssignments(filters: { businessUnitId?: string; staffId?: string; status?: WorkAssignmentStatus } = {}) {
  const params = new URLSearchParams();
  if (filters.businessUnitId) params.set("businessUnitId", filters.businessUnitId);
  if (filters.staffId) params.set("staffId", filters.staffId);
  if (filters.status) params.set("status", filters.status);
  const qs = params.toString();
  return api.get<WorkAssignment[]>(`/work-assignments${qs ? `?${qs}` : ""}`);
}
