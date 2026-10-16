import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, getUserBranchScope } from "../../shared/http/propertyContext.js";
import { AUDIT_ACTIONS, AUDIT_RESOURCE_TYPES } from "../../shared/audit/auditLog.js";
import { decodeCursor, listAuditLogs, MAX_AUDIT_PAGE_SIZE, type AuditReadScope } from "./auditService.js";

// WP-8B — narrowly authorized, read-only audit access.
//
// Chain: requireAuth (live session) → attachPropertyContext (fail-closed
// branch resolution; a restricted user asking for another branch gets 403,
// a user with no branch in a multi-branch tenant gets 403) →
// requirePermission("audit.view") (Owner via bypass; GM by default for new
// tenants; any other role only when an Owner grants it explicitly — there
// is no legacy implication, so no existing role gains it silently).
// Scope (tenant-wide vs one property) is then decided from the session, not
// from the request. There are no POST/PATCH/PUT/DELETE routes for audit
// records anywhere in the API.
const router = Router();

const ACTION_KEYS = Object.keys(AUDIT_ACTIONS) as [string, ...string[]];
const CATEGORIES = [...new Set(Object.values(AUDIT_ACTIONS).map((a) => a.category))] as [string, ...string[]];

const querySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  action: z.enum(ACTION_KEYS).optional(),
  category: z.enum(CATEGORIES).optional(),
  resourceType: z.enum(AUDIT_RESOURCE_TYPES).optional(),
  resourceId: z.string().min(1).max(64).optional(),
  actorUserId: z.string().min(1).max(64).optional(),
  actorType: z.enum(["STAFF_USER", "GUEST", "PUBLIC", "SYSTEM", "PAYMENT_PROVIDER"]).optional(),
  outcome: z.enum(["SUCCESS", "DENIED", "FAILED"]).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_AUDIT_PAGE_SIZE).default(50),
  cursor: z.string().min(1).max(512).optional(),
  // propertyId is consumed by attachPropertyContext (validated, branch-
  // checked); accepted here only so strict parsing doesn't reject it.
  propertyId: z.string().optional(),
});

router.get(
  "/audit-logs/catalog",
  requireAuth,
  attachPropertyContext,
  requirePermission("audit.view"),
  asyncHandler(async (_req, res) => {
    res.json({
      actions: Object.entries(AUDIT_ACTIONS).map(([action, meta]) => ({ action, ...meta })),
      categories: CATEGORIES,
      resourceTypes: AUDIT_RESOURCE_TYPES,
      actorTypes: ["STAFF_USER", "GUEST", "PUBLIC", "SYSTEM", "PAYMENT_PROVIDER"],
      outcomes: ["SUCCESS", "DENIED", "FAILED"],
    });
  }),
);

router.get(
  "/audit-logs",
  requireAuth,
  attachPropertyContext,
  requirePermission("audit.view"),
  asyncHandler(async (req, res) => {
    const parsed = querySchema.strict().safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const { limit, cursor: rawCursor, propertyId: _ignored, ...filters } = parsed.data;
    const cursor = rawCursor ? decodeCursor(rawCursor) : undefined;
    if (rawCursor && !cursor) {
      res.status(400).json({ error: "Invalid cursor" });
      return;
    }

    const branchScope = await getUserBranchScope(req.auth!);
    const contextPropertyId = req.propertyContext?.propertyId;
    let scope: AuditReadScope;
    if (branchScope.kind === "UNRESTRICTED") {
      scope = { kind: "TENANT", propertyId: contextPropertyId };
    } else {
      // attachPropertyContext forces a restricted user's context to their own
      // branch; NO_ACCESS never reaches this point. Fail closed regardless.
      if (!contextPropertyId || contextPropertyId !== branchScope.ownPropertyId) {
        res.status(403).json({ error: "No branch is assigned to your account. Contact an administrator." });
        return;
      }
      scope = { kind: "PROPERTY", propertyId: contextPropertyId };
    }

    const result = await listAuditLogs(req.auth!.tenantId, scope, filters, { limit, cursor: cursor ?? undefined });
    res.json({ ...result, scope: scope.kind });
  }),
);

export default router;
