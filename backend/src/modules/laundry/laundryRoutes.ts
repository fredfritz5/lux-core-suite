import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import {
  createLaundryRequest,
  listLaundryRequests,
  startLaundry,
  markLaundryReady,
  markLaundryDelivered,
} from "./laundryService.js";
import { InvalidLaundryTransitionError } from "./laundryStateMachine.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/laundry-requests",
  requireAuth,
  asyncHandler(async (req, res) => {
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    res.json(await listLaundryRequests(req.auth!.tenantId, propertyId));
  }),
);

const createLaundryRequestSchema = z.object({
  propertyId: z.string(),
  roomId: z.string(),
  itemsDescription: z.string().min(1),
  price: z.coerce.number().positive().optional(),
});

router.post(
  "/laundry-requests",
  requireAuth,
  requirePermission("laundry_request"),
  asyncHandler(async (req, res) => {
    const parsed = createLaundryRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const request = await createLaundryRequest(req.auth!.tenantId, parsed.data);
    res.status(201).json(request);
  }),
);

function registerTransitionRoute(path: string, transition: (tenantId: string, id: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    requirePermission("laundry_manage"),
    asyncHandler(async (req, res) => {
      try {
        const request = await transition(req.auth!.tenantId, req.params.id);
        res.json(request);
      } catch (error) {
        if (isNotFoundError(error)) {
          res.status(404).json({ error: "Laundry request not found" });
          return;
        }
        if (error instanceof InvalidLaundryTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        throw error;
      }
    }),
  );
}

registerTransitionRoute("/laundry-requests/:id/start", startLaundry);
registerTransitionRoute("/laundry-requests/:id/mark-ready", markLaundryReady);
registerTransitionRoute("/laundry-requests/:id/mark-delivered", markLaundryDelivered);

export default router;
