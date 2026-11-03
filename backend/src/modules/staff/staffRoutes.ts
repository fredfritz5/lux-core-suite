import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, getUserBranchScope, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listStaff,
  createStaff,
  updateStaff,
  updateStaffStatus,
  grantSystemAccess,
  RoleNotFoundError,
  RoleNotAssignableError,
  StaffAlreadyHasAccountError,
  EmailAlreadyInUseError,
  BranchReassignmentDeniedError,
  RoleGrantExceedsAuthorityError,
  SelfGrantNotAllowedError,
  GrantorAuthorityChangedError,
  StaffNotEligibleForAccessError,
  CannotRemoveSelfError,
  OwnerRemovalNotAllowedError,
  LastOwnerError,
  OpenCashierSessionError,
  listStaffSkills,
  addStaffSkill,
  removeStaffSkill,
  listStaffCertifications,
  addStaffCertification,
  updateStaffCertificationStatus,
  removeStaffCertification,
  listStaffAvailability,
  addStaffAvailability,
  removeStaffAvailability,
} from "./staffService.js";
import { recordDeniedAuditEvent } from "../../shared/audit/auditLog.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const businessUnitId = typeof req.query.businessUnitId === "string" ? req.query.businessUnitId : undefined;
    const staff = await listStaff(req.auth!.tenantId, req.propertyContext?.propertyId, businessUnitId, req.query.includeRemoved === "true");
    res.json(staff);
  }),
);

const createStaffSchema = z.object({
  fullName: z.string().min(1),
  employeeNumber: z.string().min(1).optional(),
  jobTitle: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
  email: z.string().email().optional(),
  hireDate: z.coerce.date().optional(),
  managerId: z.string().min(1).optional(),
  primaryPropertyId: z.string().min(1).optional(),
  primaryBusinessUnitId: z.string().min(1).optional(),
  responsibilities: z.array(z.string()).optional(),
});

// Phase D3.1 — deliberately no email/password here. A staff record is a
// complete workforce fact on its own; login is a separate, optional step
// via POST /staff/:id/grant-access below.
router.post(
  "/staff",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = createStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const scope = await getUserBranchScope(req.auth!);
    try {
      const staff = await createStaff(req.auth!.tenantId, parsed.data, req.propertyContext?.propertyId, scope.kind === "UNRESTRICTED");
      res.status(201).json(staff);
    } catch (error) {
      if (error instanceof BranchReassignmentDeniedError) {
        res.status(403).json({ error: "You can't assign staff to a branch outside your own." });
        return;
      }
      throw error;
    }
  }),
);

const updateStaffSchema = z.object({
  fullName: z.string().min(1).optional(),
  employeeNumber: z.string().min(1).optional(),
  jobTitle: z.string().min(1).optional(),
  phone: z.string().min(1).optional(),
  email: z.string().email().optional(),
  hireDate: z.coerce.date().optional(),
  managerId: z.string().min(1).nullable().optional(),
  primaryPropertyId: z.string().min(1).nullable().optional(),
  primaryBusinessUnitId: z.string().min(1).nullable().optional(),
  responsibilities: z.array(z.string()).optional(),
});

router.patch(
  "/staff/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = updateStaffSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const scope = await getUserBranchScope(req.auth!);
    try {
      const staff = await updateStaff(
        req.auth!.tenantId,
        req.params.id,
        parsed.data,
        req.propertyContext?.propertyId,
        scope.kind === "UNRESTRICTED",
      );
      res.json(staff);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      if (error instanceof BranchReassignmentDeniedError) {
        res.status(403).json({ error: "You can't move staff to a branch outside your own." });
        return;
      }
      throw error;
    }
  }),
);

const updateStaffStatusSchema = z.object({ employmentStatus: z.enum(["ACTIVE", "ON_LEAVE", "TERMINATED"]) });

router.patch(
  "/staff/:id/status",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = updateStaffStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const staff = await updateStaffStatus(req.auth!.tenantId, req.params.id, parsed.data.employmentStatus, req.propertyContext?.propertyId, {
        userId: req.auth!.userId,
        role: req.auth!.role,
      });
      res.json(staff);
    } catch (error) {
      // Refused removals are security-relevant (someone tried to lock out an Owner, themselves, or leave a till open).
      // The change rolled back, so the refusal is recorded on its own, like a refused access grant.
      const removalRefusal =
        error instanceof CannotRemoveSelfError
          ? { reason: "self_removal", status: 403 }
          : error instanceof OwnerRemovalNotAllowedError
            ? { reason: "owner_removal_by_non_owner", status: 403 }
            : error instanceof LastOwnerError
              ? { reason: "last_owner", status: 409 }
              : error instanceof OpenCashierSessionError
                ? { reason: "open_cashier_session", status: 409 }
                : undefined;
      if (removalRefusal) {
        await recordDeniedAuditEvent(req.auth!.tenantId, {
          action: "staff.removal.denied",
          resourceType: "staff",
          resourceId: req.params.id,
          propertyId: req.propertyContext?.propertyId ?? null,
          metadata: { reason: removalRefusal.reason },
        });
        res.status(removalRefusal.status).json({ error: (error as Error).message, code: removalRefusal.reason });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

const grantAccessSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  role: z.string().min(1),
});

// The reverse of how staff creation used to work: an existing Staff
// record gets a User linked to it, rather than a User being how the
// Staff record came to exist in the first place.
router.post(
  "/staff/:id/grant-access",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = grantAccessSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    // WP-8A1 — the grant ceiling's actor, resolved entirely server-side
    // (session + getUserBranchScope), never from the request body.
    const scope = await getUserBranchScope(req.auth!);
    try {
      const user = await grantSystemAccess(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId, {
        userId: req.auth!.userId,
        role: req.auth!.role,
        unrestricted: scope.kind === "UNRESTRICTED",
        ownPropertyId: scope.ownPropertyId,
      });
      res.status(201).json(user);
    } catch (error) {
      // WP-8B — refused grant attempts are security events. The grant's own
      // transaction rolled back, so the refusal is recorded separately
      // (recordDeniedAuditEvent) before answering. Not-found/validation
      // errors are not recorded (nothing was attempted against a real target).
      const deniedReason =
        error instanceof RoleGrantExceedsAuthorityError
          ? "exceeds_grantor_authority"
          : error instanceof SelfGrantNotAllowedError
            ? "self_grant"
            : error instanceof GrantorAuthorityChangedError
              ? "grantor_authority_changed"
              : error instanceof RoleNotAssignableError
                ? "role_not_assignable"
                : undefined;
      if (deniedReason) {
        await recordDeniedAuditEvent(req.auth!.tenantId, {
          action: "staff.access.grant_denied",
          resourceType: "staff",
          resourceId: req.params.id,
          propertyId: req.propertyContext?.propertyId ?? scope.ownPropertyId ?? null,
          metadata: {
            reason: deniedReason,
            requestedRole: parsed.data.role,
            ...(error instanceof RoleGrantExceedsAuthorityError ? { missingPermissions: error.missing } : {}),
          },
        });
      }
      if (
        error instanceof RoleGrantExceedsAuthorityError ||
        error instanceof SelfGrantNotAllowedError ||
        error instanceof GrantorAuthorityChangedError
      ) {
        res.status(403).json({ error: error.message });
        return;
      }
      if (error instanceof StaffNotEligibleForAccessError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof StaffAlreadyHasAccountError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof RoleNotFoundError || error instanceof RoleNotAssignableError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof EmailAlreadyInUseError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

// --- Skills, Certifications, Availability ---
// Phase 3 (shared workforce foundation, 2026-08-31).

router.get(
  "/staff/:staffId/skills",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await listStaffSkills(req.auth!.tenantId, req.params.staffId, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

const addSkillSchema = z.object({ name: z.string().min(1), notes: z.string().optional() });

router.post(
  "/staff/:staffId/skills",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = addSkillSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const skill = await addStaffSkill(req.auth!.tenantId, req.params.staffId, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(skill);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/staff/skills/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      await removeStaffSkill(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Skill not found" });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/staff/:staffId/certifications",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await listStaffCertifications(req.auth!.tenantId, req.params.staffId, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

const addCertificationSchema = z.object({
  name: z.string().min(1),
  issuingBody: z.string().optional(),
  issueDate: z.coerce.date().optional(),
  expiryDate: z.coerce.date().optional(),
});

router.post(
  "/staff/:staffId/certifications",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = addCertificationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const cert = await addStaffCertification(req.auth!.tenantId, req.params.staffId, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(cert);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

const updateCertificationStatusSchema = z.object({ status: z.enum(["ACTIVE", "EXPIRED", "REVOKED"]) });

router.patch(
  "/staff/certifications/:id/status",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = updateCertificationStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const cert = await updateStaffCertificationStatus(req.auth!.tenantId, req.params.id, parsed.data.status, req.propertyContext?.propertyId);
      res.json(cert);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Certification not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/staff/certifications/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      await removeStaffCertification(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Certification not found" });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/staff/:staffId/availability",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      res.json(await listStaffAvailability(req.auth!.tenantId, req.params.staffId, req.propertyContext?.propertyId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

const addAvailabilitySchema = z.object({
  status: z.enum(["AVAILABLE", "UNAVAILABLE", "ON_LEAVE", "OFF_DAY"]),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  notes: z.string().optional(),
});

router.post(
  "/staff/:staffId/availability",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    const parsed = addAvailabilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const availability = await addStaffAvailability(req.auth!.tenantId, req.params.staffId, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(availability);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Staff member not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/staff/availability/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff"),
  asyncHandler(async (req, res) => {
    try {
      await removeStaffAvailability(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Availability entry not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
