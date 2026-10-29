import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { acknowledge, listMine, markAllRead, markRead, NotificationError, unreadCount } from "./operationalNotificationService.js";

// "My notifications": strictly the signed-in person's own inbox (recipient = the login). There is no way to read, mark or
// acknowledge anyone else's. Target access is re-checked on every read (see canOpenTarget).
const router = Router();

const wrap = (fn: (req: Request, res: Response) => Promise<void>) =>
  asyncHandler(async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof NotificationError) {
        res.status(error.status).json({ error: error.message, code: error.code });
        return;
      }
      throw error;
    }
  });

router.get("/my-notifications", requireAuth, wrap(async (req, res) => {
  const q = z.object({ unread: z.enum(["true", "false"]).optional(), cursor: z.string().optional(), limit: z.coerce.number().int().optional() }).safeParse(req.query);
  if (!q.success) {
    res.status(400).json({ error: "Invalid request", code: "INVALID_REQUEST", details: q.error.flatten() });
    return;
  }
  res.json(await listMine(req.auth!, { unreadOnly: q.data.unread === "true", cursor: q.data.cursor, limit: q.data.limit }));
}));

router.get("/my-notifications/unread-count", requireAuth, wrap(async (req, res) => {
  res.json(await unreadCount(req.auth!));
}));

router.post("/my-notifications/read-all", requireAuth, wrap(async (req, res) => {
  res.json(await markAllRead(req.auth!));
}));

router.post("/my-notifications/:id/read", requireAuth, wrap(async (req, res) => {
  res.json(await markRead(req.auth!, req.params.id));
}));

router.post("/my-notifications/:id/acknowledge", requireAuth, wrap(async (req, res) => {
  res.json(await acknowledge(req.auth!, req.params.id));
}));

export default router;
