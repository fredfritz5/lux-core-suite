import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { env } from "../../config/env.js";
import {
  listOrders,
  createOrder,
  receiveOrder,
  advanceStage,
  markCollected,
  markDelivered,
  cancelOrder,
  payOrder,
  initiateMpesaPaymentForOrder,
  ItemPropertyMismatchError,
  InvalidLaundryOrderTransitionError,
  OrderNotReadyForPaymentError,
  OrderNotPayableError,
  MpesaPhoneRequiredError,
} from "./laundryOrderService.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/laundry-services/orders",
  requireAuth,
  attachPropertyContext,
  requirePermission("laundryServices.orders.view"),
  asyncHandler(async (req, res) => {
    res.json(await listOrders(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const createSchema = z.object({
  guestName: z.string().optional(),
  guestPhone: z.string().min(1).optional(),
  notes: z.string().optional(),
  roomId: z.string().min(1).optional(),
  startAtReceived: z.boolean().optional(),
  items: z
    .array(
      z.object({
        serviceId: z.string().min(1),
        quantity: z.coerce.number().int().positive(),
      }),
    )
    .min(1),
});

router.post(
  "/laundry-services/orders",
  requireAuth,
  attachPropertyContext,
  requirePermission("laundryServices.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const order = await createOrder(req.auth!.tenantId, propertyId, { ...parsed.data, staffId });
      res.status(201).json(order);
    } catch (error) {
      if (error instanceof ItemPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

function transitionRoute(path: string, action: (tenantId: string, id: string, contextPropertyId?: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    requirePermission("laundryServices.orders.manage"),
    asyncHandler(async (req, res) => {
      try {
        const order = await action(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(order);
      } catch (error) {
        if (error instanceof InvalidLaundryOrderTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
          res.status(404).json({ error: "Laundry order not found" });
          return;
        }
        throw error;
      }
    }),
  );
}

transitionRoute("/laundry-services/orders/:id/receive", receiveOrder);
transitionRoute("/laundry-services/orders/:id/advance", advanceStage);
transitionRoute("/laundry-services/orders/:id/collected", markCollected);
transitionRoute("/laundry-services/orders/:id/delivered", markDelivered);
transitionRoute("/laundry-services/orders/:id/cancel", cancelOrder);

const paySchema = z.object({
  method: z.enum(["CASH", "CARD", "MPESA"]),
  phoneNumber: z.string().regex(/^254\d{9}$/, "Phone number must be in format 2547XXXXXXXX").optional(),
});

router.patch(
  "/laundry-services/orders/:id/pay",
  requireAuth,
  attachPropertyContext,
  requirePermission("laundryServices.orders.manage"),
  asyncHandler(async (req, res) => {
    const parsed = paySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      if (parsed.data.method === "MPESA") {
        if (!parsed.data.phoneNumber) throw new MpesaPhoneRequiredError();
        const payment = await initiateMpesaPaymentForOrder(
          req.auth!.tenantId,
          req.params.id,
          { phoneNumber: parsed.data.phoneNumber, callbackBaseUrl: env.mpesa.callbackBaseUrl },
          req.propertyContext?.propertyId,
        );
        res.json(payment);
        return;
      }
      const order = await payOrder(req.auth!.tenantId, req.params.id, { method: parsed.data.method }, req.propertyContext?.propertyId);
      res.json(order);
    } catch (error) {
      if (error instanceof OrderNotReadyForPaymentError || error instanceof OrderNotPayableError || error instanceof MpesaPhoneRequiredError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Laundry order not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
