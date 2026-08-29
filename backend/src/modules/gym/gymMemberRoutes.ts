import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listMembers,
  createMember,
  updateMember,
  deleteMember,
  changeMembershipStatus,
  sellMembership,
  activateMembership,
  InvalidMembershipTransitionError,
  ParentPropertyMismatchError,
  MemberNotPendingError,
} from "./gymMemberService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/gym/members",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.members.view"),
  asyncHandler(async (req, res) => {
    const members = await listMembers(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(members);
  }),
);

const createMemberSchema = z.object({
  planId: z.string().min(1),
  fullName: z.string().min(1),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  startDate: z.string().min(1),
  endDate: z.string().min(1),
});

router.post(
  "/gym/members",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.members.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const member = await createMember(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(member);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That plan does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const sellMembershipSchema = z.object({
  planId: z.string().min(1),
  fullName: z.string().min(1),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  startDate: z.string().min(1),
  endDate: z.string().min(1),
  method: z.enum(["CASH", "CARD"]),
});

router.post(
  "/gym/members/sell",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.members.manage"),
  asyncHandler(async (req, res) => {
    const parsed = sellMembershipSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const member = await sellMembership(req.auth!.tenantId, propertyId, parsed.data);
      res.status(201).json(member);
    } catch (error) {
      if (error instanceof ParentPropertyMismatchError) {
        res.status(400).json({ error: "That plan does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

const updateMemberSchema = z.object({
  planId: z.string().min(1).optional(),
  fullName: z.string().min(1).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  startDate: z.string().min(1).optional(),
  endDate: z.string().min(1).optional(),
});

router.patch(
  "/gym/members/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.members.manage"),
  asyncHandler(async (req, res) => {
    const parsed = updateMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const member = await updateMember(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(member);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Member not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/gym/members/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.members.manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteMember(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Member not found" });
        return;
      }
      throw error;
    }
  }),
);

const setStatusSchema = z.object({
  status: z.enum(["PENDING", "ACTIVE", "FROZEN", "EXPIRED", "SUSPENDED", "CANCELLED"]),
});

router.patch(
  "/gym/members/:id/status",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.members.manage"),
  asyncHandler(async (req, res) => {
    const parsed = setStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const member = await changeMembershipStatus(req.auth!.tenantId, req.params.id, parsed.data.status, req.propertyContext?.propertyId);
      res.json(member);
    } catch (error) {
      if (error instanceof InvalidMembershipTransitionError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Member not found" });
        return;
      }
      throw error;
    }
  }),
);

const activateSchema = z.object({ method: z.enum(["CASH", "CARD"]) });

router.patch(
  "/gym/members/:id/activate",
  requireAuth,
  attachPropertyContext,
  requirePermission("gym.members.manage"),
  asyncHandler(async (req, res) => {
    const parsed = activateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const member = await activateMembership(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(member);
    } catch (error) {
      if (error instanceof MemberNotPendingError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Member not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
