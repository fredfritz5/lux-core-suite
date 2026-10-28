import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { attachPropertyContext, getUserBranchScope, assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { describeMyAccess } from "../permissions/accessControl.js";
import {
  AssignmentAlreadyExistsError,
  AssignmentNotFoundError,
  BranchOutsideActorScopeError,
  InvalidBusinessUnitError,
  RoleUnitMismatchError,
  StaffHasNoAccountError,
  assignRole,
  changePrimaryRole,
  getStaffAccess,
  recordAssignmentDenied,
  revokeAssignment,
  type AssignmentActor,
} from "./roleAssignmentService.js";
import {
  GrantorAuthorityChangedError,
  RoleGrantExceedsAuthorityError,
  RoleNotAssignableError,
  RoleNotFoundError,
  SelfGrantNotAllowedError,
  StaffNotEligibleForAccessError,
} from "./staffService.js";

const router = Router();

// The signed-in login's complete effective access, per branch — one call for
// the web navigation and the future mobile app. Navigation built from it is a
// convenience only: every request is still authorized by the server.
router.get(
  "/my-access",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await describeMyAccess(req.auth!));
  }),
);

const assignSchema = z.object({
  roleKey: z.string().trim().min(1),
  propertyId: z.string().trim().min(1),
  businessUnitId: z.string().trim().min(1).nullish(),
  reason: z.string().trim().max(300).nullish(),
});
const revokeSchema = z.object({ reason: z.string().trim().max(300).nullish() });
const primaryRoleSchema = z.object({ roleKey: z.string().trim().min(1) });

async function actorOf(req: Request): Promise<AssignmentActor> {
  const scope = await getUserBranchScope(req.auth!);
  return { userId: req.auth!.userId, role: req.auth!.role, unrestricted: scope.kind === "UNRESTRICTED" };
}

// Maps a service error to an HTTP answer; returns true when it handled it.
function respondKnown(res: Response, error: unknown): boolean {
  if (
    error instanceof RoleGrantExceedsAuthorityError ||
    error instanceof SelfGrantNotAllowedError ||
    error instanceof GrantorAuthorityChangedError ||
    error instanceof BranchOutsideActorScopeError
  ) {
    res.status(403).json({ error: (error as Error).message });
    return true;
  }
  if (error instanceof AssignmentAlreadyExistsError || error instanceof StaffNotEligibleForAccessError || error instanceof StaffHasNoAccountError) {
    res.status(409).json({ error: (error as Error).message });
    return true;
  }
  if (
    error instanceof RoleNotFoundError ||
    error instanceof RoleNotAssignableError ||
    error instanceof RoleUnitMismatchError ||
    error instanceof InvalidBusinessUnitError
  ) {
    res.status(400).json({ error: (error as Error).message });
    return true;
  }
  if (error instanceof AssignmentNotFoundError || error instanceof PropertyMismatchError || (error as { code?: string })?.code === "P2025") {
    res.status(404).json({ error: "Not found" });
    return true;
  }
  return false;
}

function deniedReason(error: unknown): string | undefined {
  if (error instanceof RoleGrantExceedsAuthorityError) return "exceeds_grantor_authority";
  if (error instanceof SelfGrantNotAllowedError) return "self_grant";
  if (error instanceof GrantorAuthorityChangedError) return "grantor_authority_changed";
  if (error instanceof RoleNotAssignableError) return "role_not_assignable";
  if (error instanceof BranchOutsideActorScopeError) return "branch_outside_scope";
  return undefined;
}

router.get(
  "/staff/:id/access",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      const staff = await withTenant(req.auth!.tenantId, (tx) =>
        tx.staff.findUniqueOrThrow({ where: { id: req.params.id }, select: { primaryPropertyId: true } }),
      );
      assertPropertyContextMatch(staff.primaryPropertyId, req.propertyContext?.propertyId);
      res.json(await getStaffAccess(req.auth!.tenantId, req.params.id));
    } catch (error) {
      if (respondKnown(res, error)) return;
      throw error;
    }
  }),
);

router.post(
  "/staff/:id/role-assignments",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = assignSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const row = await assignRole(req.auth!.tenantId, await actorOf(req), req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(row);
    } catch (error) {
      const reason = deniedReason(error);
      if (reason) {
        await recordAssignmentDenied(req.auth!.tenantId, {
          staffId: req.params.id,
          propertyId: req.propertyContext?.propertyId ?? null,
          reason,
          roleKey: parsed.data.roleKey,
          missing: error instanceof RoleGrantExceedsAuthorityError ? error.missing : undefined,
        });
      }
      if (respondKnown(res, error)) return;
      throw error;
    }
  }),
);

router.post(
  "/staff/:id/role-assignments/:assignmentId/revoke",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = revokeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const row = await revokeAssignment(req.auth!.tenantId, await actorOf(req), req.params.assignmentId, parsed.data.reason ?? null, req.propertyContext?.propertyId);
      res.json(row);
    } catch (error) {
      const reason = deniedReason(error);
      if (reason) await recordAssignmentDenied(req.auth!.tenantId, { staffId: req.params.id, propertyId: req.propertyContext?.propertyId ?? null, reason });
      if (respondKnown(res, error)) return;
      throw error;
    }
  }),
);

router.put(
  "/staff/:id/primary-role",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = primaryRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await changePrimaryRole(req.auth!.tenantId, await actorOf(req), req.params.id, parsed.data.roleKey, req.propertyContext?.propertyId));
    } catch (error) {
      const reason = deniedReason(error);
      if (reason) {
        await recordAssignmentDenied(req.auth!.tenantId, {
          staffId: req.params.id,
          propertyId: req.propertyContext?.propertyId ?? null,
          reason,
          roleKey: parsed.data.roleKey,
          missing: error instanceof RoleGrantExceedsAuthorityError ? error.missing : undefined,
        });
      }
      if (respondKnown(res, error)) return;
      throw error;
    }
  }),
);

export default router;
