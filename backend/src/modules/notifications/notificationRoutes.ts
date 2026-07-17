import { Router } from "express";
import { Prisma } from "@prisma/client";
import { listNotifications, markNotificationRead } from "./notificationService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/notifications",
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json(await listNotifications(req.auth!.tenantId));
  }),
);

router.patch(
  "/notifications/:id/read",
  requireAuth,
  asyncHandler(async (req, res) => {
    try {
      const notification = await markNotificationRead(req.auth!.tenantId, req.params.id);
      res.json(notification);
    } catch (error) {
      if (isNotFoundError(error)) {
        res.status(404).json({ error: "Notification not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
