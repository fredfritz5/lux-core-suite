import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { createSecurityLog, listSecurityLogs, resolveSecurityLog } from "./securityService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/security-logs",
  requireAuth,
  attachPropertyContext,
  requirePermission("security"),
  asyncHandler(async (req, res) => {
    res.json(await listSecurityLogs(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const createSecurityLogSchema = z.object({
  propertyId: z.string(),
  type: z.enum(["VISITOR", "INCIDENT", "PATROL"]),
  description: z.string().min(1),
});

router.post(
  "/security-logs",
  requireAuth,
  attachPropertyContext,
  requirePermission("security_create"),
  asyncHandler(async (req, res) => {
    const parsed = createSecurityLogSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const log = await createSecurityLog(req.auth!.tenantId, parsed.data);
    res.status(201).json(log);
  }),
);

router.patch(
  "/security-logs/:id/resolve",
  requireAuth,
  attachPropertyContext,
  requirePermission("security"),
  asyncHandler(async (req, res) => {
    try {
      const log = await resolveSecurityLog(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(log);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Security log not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
