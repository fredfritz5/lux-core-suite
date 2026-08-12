import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import { connectPostgres, prisma } from "./shared/db/prisma.js";
import { redis } from "./shared/redis/redis.js";
import tenantRoutes from "./modules/tenants/tenantRoutes.js";
import reservationRoutes from "./modules/reservations/reservationRoutes.js";
import authRoutes from "./modules/auth/authRoutes.js";
import roomStatusRoutes from "./modules/housekeeping/roomStatusRoutes.js";
import paymentRoutes from "./modules/payments/paymentRoutes.js";
import guestRoutes from "./modules/guests/guestRoutes.js";
import reportingRoutes from "./modules/reporting/reportingRoutes.js";
import publicRoutes from "./modules/public/publicRoutes.js";
import kitchenRoutes from "./modules/kitchen/kitchenRoutes.js";
import laundryRoutes from "./modules/laundry/laundryRoutes.js";
import securityRoutes from "./modules/security/securityRoutes.js";
import supplierRoutes from "./modules/suppliers/supplierRoutes.js";
import accountingRoutes from "./modules/accounting/accountingRoutes.js";
import notificationRoutes from "./modules/notifications/notificationRoutes.js";
import channelRoutes from "./modules/channels/channelRoutes.js";
import superAdminAuthRoutes from "./modules/superAdmin/superAdminAuthRoutes.js";
import superAdminRoutes from "./modules/superAdmin/superAdminRoutes.js";
import facilityRoutes from "./modules/facilities/facilityRoutes.js";
import staffActivityRoutes from "./modules/staffActivity/staffActivityRoutes.js";
import guestAuthRoutes from "./modules/guestAuth/guestAuthRoutes.js";
import guestPortalRoutes from "./modules/guestPortal/guestPortalRoutes.js";
import mediaRoutes from "./modules/media/mediaRoutes.js";
import cmsRoutes from "./modules/cms/cmsRoutes.js";
import guestServicesRoutes from "./modules/guestServices/guestServicesRoutes.js";
import permissionRoutes from "./modules/permissions/permissionRoutes.js";
import maintenanceRoutes from "./modules/maintenance/maintenanceRoutes.js";
import guestRequestsRoutes from "./modules/guestRequests/guestRequestsRoutes.js";
import lostFoundRoutes from "./modules/lostFound/lostFoundRoutes.js";
import inventoryRoutes from "./modules/inventory/inventoryRoutes.js";
import staffShiftRoutes from "./modules/staffShifts/staffShiftRoutes.js";
import automationRoutes from "./modules/automation/automationRoutes.js";
import aiRoutes from "./modules/ai/aiRoutes.js";
import { startEventDispatcher } from "./shared/events/dispatcher.js";
import { startReservationEventSubscriber } from "./modules/housekeeping/reservationEventSubscriber.js";
import { startNotificationEventSubscriber } from "./modules/notifications/notificationEventSubscriber.js";
import { startCheckoutPasswordExpirySubscriber } from "./modules/guestAuth/checkoutPasswordExpirySubscriber.js";
import { startOtaSyncPoller } from "./modules/channels/otaSyncPoller.js";
import { startAutomationEventSubscriber } from "./modules/automation/automationEventSubscriber.js";

// Accepts the bare platform domain and its two staff subdomains
// (hotel-operations.com, frontdesk.hotel-operations.com,
// super.hotel-operations.com — any port), since all of these share the same
// backend and the same login session. Also accepts any tenant's own
// connected domain (Tenant.domain) — a real, separate domain entirely (every
// tenant's guest site lives on one, never a subdomain of ours), so it can't
// be recognized by pattern matching alone and needs an actual lookup.
// Requests with no Origin header at all (curl, server-to-server) are left to
// pass through — browsers only enforce CORS when Origin is actually present.
async function isAllowedOrigin(origin: string): Promise<boolean> {
  if (env.additionalAllowedOrigins.includes(origin)) {
    return true;
  }

  let hostname: string;
  try {
    hostname = new URL(origin).hostname;
  } catch {
    return false;
  }

  if (hostname === env.siteDomain || hostname.endsWith(`.${env.siteDomain}`)) {
    return true;
  }

  const tenant = await prisma.tenant.findUnique({ where: { domain: hostname } });
  return tenant !== null;
}

async function main() {
  await connectPostgres();

  const app = express();
  // Nginx sits in front of this process in production — without this,
  // req.ip/express-rate-limit see Nginx's own loopback address for every
  // request instead of the real client IP, collapsing per-IP rate limits
  // (e.g. guestAuthRoutes.ts's authLimiter) into one shared global bucket.
  // "1" trusts exactly one hop (the local Nginx reverse proxy), not an
  // arbitrary chain of forwarders.
  app.set("trust proxy", 1);
  app.use(
    cors({
      async origin(origin, callback) {
        if (!origin || (await isAllowedOrigin(origin))) {
          callback(null, true);
        } else {
          callback(new Error(`Origin ${origin} is not allowed`));
        }
      },
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use(express.json());

  app.get("/health", async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, postgres: "connected", redis: redis.status });
  });

  app.use(authRoutes);
  app.use(tenantRoutes);
  app.use(reservationRoutes);
  app.use(roomStatusRoutes);
  app.use(paymentRoutes);
  app.use(guestRoutes);
  app.use(reportingRoutes);
  app.use(publicRoutes);
  app.use(kitchenRoutes);
  app.use(laundryRoutes);
  app.use(securityRoutes);
  app.use(supplierRoutes);
  app.use(accountingRoutes);
  app.use(notificationRoutes);
  app.use(channelRoutes);
  app.use(superAdminAuthRoutes);
  app.use(superAdminRoutes);
  app.use(facilityRoutes);
  app.use(staffActivityRoutes);
  app.use(guestAuthRoutes);
  app.use(guestPortalRoutes);
  app.use(mediaRoutes);
  app.use(cmsRoutes);
  app.use(guestServicesRoutes);
  app.use(permissionRoutes);
  app.use(maintenanceRoutes);
  app.use(guestRequestsRoutes);
  app.use(lostFoundRoutes);
  app.use(inventoryRoutes);
  app.use(staffShiftRoutes);
  app.use(automationRoutes);
  app.use(aiRoutes);

  startEventDispatcher();
  await startReservationEventSubscriber();
  await startNotificationEventSubscriber();
  await startCheckoutPasswordExpirySubscriber();
  await startAutomationEventSubscriber();
  startOtaSyncPoller();

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("[server] unhandled error", err);
    res.status(500).json({ error: "Internal server error" });
  });

  app.listen(env.port, () => {
    console.log(`[server] listening on port ${env.port}`);
  });
}

main().catch((err) => {
  console.error("[server] fatal startup error", err);
  process.exit(1);
});
