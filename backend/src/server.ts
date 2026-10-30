import express from "express";
import { errorHandler } from "./shared/http/errorHandler.js";
import cors from "cors";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import { connectPostgres, prisma } from "./shared/db/prisma.js";
import { redis } from "./shared/redis/redis.js";
import tenantRoutes from "./modules/tenants/tenantRoutes.js";
import propertyRoutes from "./modules/properties/propertyRoutes.js";
import accommodationOwnerRoutes from "./modules/accommodation/accommodationOwnerRoutes.js";
import subscriptionRoutes from "./modules/subscriptions/subscriptionRoutes.js";
import authRoutes from "./modules/auth/authRoutes.js";
import paymentRoutes from "./modules/payments/paymentRoutes.js";
import razzoPayWebhookRoutes from "./modules/payments/razzoPayWebhookRoutes.js";
import guestRoutes from "./modules/guests/guestRoutes.js";
import reportingRoutes from "./modules/reporting/reportingRoutes.js";
import publicRoutes from "./modules/public/publicRoutes.js";
import kitchenRoutes from "./modules/kitchen/kitchenRoutes.js";
import restaurantOpsRoutes from "./modules/restaurantOps/restaurantOpsRoutes.js";
import { classifyTransientDbError, describePool, recordTransientDbError, transientDbErrorStats } from "./shared/db/transientErrors.js";
import securityRoutes from "./modules/security/securityRoutes.js";
import supplierRoutes from "./modules/suppliers/supplierRoutes.js";
import accountingRoutes from "./modules/accounting/accountingRoutes.js";
import notificationRoutes from "./modules/notifications/notificationRoutes.js";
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
import auditRoutes from "./modules/audit/auditRoutes.js";
import maintenanceRoutes from "./modules/maintenance/maintenanceRoutes.js";
import guestRequestsRoutes from "./modules/guestRequests/guestRequestsRoutes.js";
import lostFoundRoutes from "./modules/lostFound/lostFoundRoutes.js";
import inventoryRoutes from "./modules/inventory/inventoryRoutes.js";
import stockCountRoutes from "./modules/stockCounts/stockCountRoutes.js";
import inventoryTransferRoutes from "./modules/inventoryTransfers/inventoryTransferRoutes.js";
import equipmentRoutes from "./modules/equipment/equipmentRoutes.js";
import pricingRoutes from "./modules/pricing/pricingRoutes.js";
import recipeRoutes from "./modules/restaurant/recipeRoutes.js";
import staffRoutes from "./modules/staff/staffRoutes.js";
import roleAssignmentRoutes from "./modules/staff/roleAssignmentRoutes.js";
import organizationRoutes from "./modules/organization/organizationRoutes.js";
import workAssignmentRoutes from "./modules/workAssignments/workAssignmentRoutes.js";
import staffShiftRoutes from "./modules/staffShifts/staffShiftRoutes.js";
import leaveRoutes from "./modules/leave/leaveRoutes.js";
import automationRoutes from "./modules/automation/automationRoutes.js";
import aiRoutes from "./modules/ai/aiRoutes.js";
import businessUnitRoutes from "./modules/businessUnits/businessUnitRoutes.js";
import { BUSINESS_UNITS } from "./modules/businessUnits/registry.js";
import roleRoutes from "./modules/roles/roleRoutes.js";
import roleTemplateRoutes from "./modules/roles/roleTemplateRoutes.js";
import cashierSessionRoutes from "./modules/cashierSessions/cashierSessionRoutes.js";
import approvalRoutes from "./modules/approvals/approvalRoutes.js";
import businessDateRoutes from "./modules/businessDate/businessDateRoutes.js";
import receiptRoutes from "./modules/receipts/receiptRoutes.js";
import roomChargeRoutes from "./modules/roomCharges/roomChargeRoutes.js";
import operationsRoutes from "./modules/operations/operationsRoutes.js";
import operationalNotificationRoutes from "./modules/notifications/operationalNotificationRoutes.js";
import importRoutes from "./modules/imports/importRoutes.js";
import { requireGuestAuth } from "./modules/guestAuth/guestAuthMiddleware.js";
import { requireGuestPortalAccess, requireGuestBusinessUnitActive } from "./modules/guestAuth/guestPortalAccessMiddleware.js";
import { gateRouterPaths } from "./shared/http/scopedGate.js";
import { gateRouter } from "./modules/businessUnits/businessUnitMiddleware.js";
import restaurantGuestRoutes from "./modules/restaurant/restaurantGuestRoutes.js";
import { startEventDispatcher } from "./shared/events/dispatcher.js";
import { startReservationEventSubscriber } from "./modules/housekeeping/reservationEventSubscriber.js";
import { startNotificationEventSubscriber } from "./modules/notifications/notificationEventSubscriber.js";
import { startCheckoutPasswordExpirySubscriber } from "./modules/guestAuth/checkoutPasswordExpirySubscriber.js";
import { startOtaSyncPoller } from "./modules/channels/otaSyncPoller.js";
import { startHoldExpirySweeper } from "./modules/accommodation/holdExpirySweeper.js";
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

  // A local browser can reach the same development machine through either
  // `localhost` or its loopback IP. Treat those names as equivalent only
  // when this backend is explicitly configured for local development. This
  // keeps production's domain allowlist strict while preventing a valid
  // local frontend opened at 127.0.0.1 from losing every API response to
  // CORS before React can read it.
  if (env.siteDomain === "localhost" && ["localhost", "127.0.0.1", "::1"].includes(hostname)) {
    return true;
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
  // Razzo Pay's webhook signature (once we learn its exact scheme — see
  // razzoPayWebhookRoutes.ts) will almost certainly need to verify the
  // raw bytes actually sent, not a re-serialization of the parsed body
  // (the standard HMAC-webhook gotcha). Stashing it here, on every
  // request, is cheap and harmless for every other route.
  app.use(
    express.json({
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );

  app.get("/health", async (_req, res) => {
    // Phase 5 - a health check that cannot reach the database must ANSWER (503), not throw: an uncaught rejection here used to end the
    // process, so the very probe meant to detect trouble could cause it.
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch (error) {
      const transient = classifyTransientDbError(error);
      if (transient) recordTransientDbError(transient);
      res.status(503).json({ ok: false, postgres: "unavailable", code: transient?.code ?? "DB_ERROR", db: { pool: describePool(process.env.DATABASE_URL), transient: transientDbErrorStats() } });
      return;
    }
    // environment / integrations / workers contain no secrets; they let a smoke test prove which mode this process is in.
    res.json({
      ok: true,
      postgres: "connected",
      db: { pool: describePool(process.env.DATABASE_URL), transient: transientDbErrorStats() },
      redis: redis.status,
      environment: env.environmentName,
      integrations: env.integrationsMode,
      workers: env.backgroundWorkersEnabled ? "enabled" : "disabled",
    });
  });

  app.use(authRoutes);
  app.use(tenantRoutes);
  // Platform-level, not Business-Unit-gated — see propertyRoutes.ts's
  // header comment for why a Property must be creatable regardless of
  // which (if any) Business Units an organization has installed.
  app.use(propertyRoutes);
  app.use(accommodationOwnerRoutes);
  app.use(subscriptionRoutes);
  app.use(businessUnitRoutes);
  // Every registered Business Unit's own routers, gated per-tenant by
  // requireBusinessUnit inside each (see businessUnitMiddleware.ts) —
  // mounting them here is what "no platform code needs to change to add
  // a unit" actually means: a future unit's routers arrive purely by
  // being added to BUSINESS_UNITS, not by another line in this file.
  for (const unit of BUSINESS_UNITS) {
    unit.routers.forEach((r) => app.use(r));
  }
  app.use(paymentRoutes);
  app.use(razzoPayWebhookRoutes);
  app.use(guestRoutes);
  app.use(reportingRoutes);
  app.use(publicRoutes);
  // Phase 1(b) / DEC-13 (a): the platform kitchen POS is the Restaurant unit's order engine, so it is gated by the
  // Restaurant installation + entitlement at the request's branch (it used to be reachable by any authenticated login).
  app.use(gateRouter("restaurant", kitchenRoutes));
  // Phase 4 - Restaurant role-workspace read models (kitchen display, service floor, bills, operations).
  app.use(gateRouter("restaurant", restaurantOpsRoutes));
  app.use(securityRoutes);
  app.use(supplierRoutes);
  app.use(accountingRoutes);
  app.use(notificationRoutes);
  app.use(superAdminAuthRoutes);
  app.use(superAdminRoutes);
  app.use(facilityRoutes);
  app.use(staffActivityRoutes);
  app.use(guestAuthRoutes);
  // gateRouterPaths, not a bare app.use(guestPortalRoutes) + internal
  // router.use(...) — see shared/http/scopedGate.ts for why: the whole
  // Guest Self-Service Portal is gated behind Accommodation being
  // installed/ACTIVE, but a path-unscoped gate would also incorrectly
  // intercept every staff route mounted after this line (permissions,
  // roles, media, CMS, ...), since they'd hit requireGuestAuth first and
  // 401 (no guest cookie on a staff session) before ever reaching their
  // real handler.
  app.use(gateRouterPaths(guestPortalRoutes, requireGuestAuth, requireGuestPortalAccess));
  // Restaurant's own guest-facing surface — a second, narrower gate on top
  // of the Guest Portal's own (Accommodation must be active for the portal
  // to exist at all, AND Restaurant must independently be active for this
  // specific integration). Not part of restaurantBusinessUnit.routers[] —
  // that array is staff-requireAuth-shaped via gateRouter; this is
  // guest-session-shaped, so it needs its own mount site here, same as
  // guestPortalRoutes itself.
  app.use(gateRouterPaths(restaurantGuestRoutes, requireGuestAuth, requireGuestPortalAccess, requireGuestBusinessUnitActive("restaurant")));
  app.use(mediaRoutes);
  app.use(cmsRoutes);
  app.use(guestServicesRoutes);
  app.use(permissionRoutes);
  // WP-8B — read-only audit log (GET only; `audit.view` + server-side scope).
  app.use(auditRoutes);
  app.use(maintenanceRoutes);
  app.use(guestRequestsRoutes);
  app.use(lostFoundRoutes);
  app.use(inventoryRoutes);
  app.use(stockCountRoutes);
  app.use(inventoryTransferRoutes);
  app.use(equipmentRoutes);
  // Platform-level, ungated by any single Business Unit — see
  // pricingRoutes.ts's own header comment for why (ItemVariant/Combo are
  // generic, polymorphic tables any BU's catalog can adopt; each route
  // resolves its own permission from the item's itemType instead of a
  // hardcoded resource).
  app.use(pricingRoutes);
  app.use(recipeRoutes);
  app.use(staffRoutes);
  app.use(roleAssignmentRoutes);
  app.use(organizationRoutes);
  app.use(staffShiftRoutes);
  app.use(leaveRoutes);
  app.use(workAssignmentRoutes);
  app.use(automationRoutes);
  app.use(aiRoutes);
  app.use(roleRoutes);
  app.use(roleTemplateRoutes);
  app.use(cashierSessionRoutes);
  app.use(approvalRoutes);
  app.use(businessDateRoutes);
  app.use(receiptRoutes);
  app.use(roomChargeRoutes);
  app.use(operationsRoutes);
  app.use(operationalNotificationRoutes);
  // Import-I (Excel template download + upload validation/preview only —
  // no confirm/execute endpoint exists). Platform-level, not gated by one
  // Business Unit: each workbook's own BU entitlement, destination
  // permission, and property scope are checked per request inside (see
  // modules/imports/importAuthorization.ts).
  app.use(importRoutes);

  // A deployment that shares a database or an outbox with another process (a second local API, a staging
  // environment) can switch every background consumer off with BACKGROUND_WORKERS_ENABLED=false, so outbox events
  // and pollers are never processed twice or acted on by the wrong environment. Unset means ON, exactly as before,
  // so production behaviour is unchanged. The value is parsed strictly (see config/runtimeMode.ts): a misspelling
  // stops the server instead of silently leaving the workers on.
  if (env.backgroundWorkersEnabled) {
    startEventDispatcher();
    await startReservationEventSubscriber();
    await startNotificationEventSubscriber();
    await startCheckoutPasswordExpirySubscriber();
    await startAutomationEventSubscriber();
    // Outbound calendar polling; refuses to start by itself when integrations are disabled.
    startOtaSyncPoller();
    // P2 Package 1 (A3a) — housekeeping only; hold expiry is already enforced
    // inside every claiming transaction.
    startHoldExpirySweeper();
  } else {
    console.log("[server] background workers disabled by BACKGROUND_WORKERS_ENABLED=false");
  }

  app.use(errorHandler);

  app.listen(env.port, () => {
    const pool = describePool(process.env.DATABASE_URL);
    console.log(`[server] listening on port ${env.port}`);
    console.log(`[postgres] pool: connection_limit=${pool.connectionLimit ?? "default (CPU-based)"} pool_timeout=${pool.poolTimeoutSeconds ?? "default (10 s)"}`);
  });
}

// Phase 5 - last line of defence (the supervisor is the second, never the only one). A rejection nobody handled that is only about database
// capacity (pool exhausted, a transaction that expired under load) must not take every other request down with it: it is counted and logged
// once. ANYTHING ELSE is a real bug whose consequences are unknown, so it is logged in full and the process exits for the supervisor to restart.
process.on("unhandledRejection", (reason) => {
  const transient = classifyTransientDbError(reason);
  if (transient) {
    recordTransientDbError(transient);
    return;
  }
  console.error("[server] FATAL unhandled rejection - exiting so the supervisor can restart a clean process", reason);
  setTimeout(() => process.exit(1), 100).unref();
});
process.on("uncaughtException", (error) => {
  const transient = classifyTransientDbError(error);
  if (transient) {
    recordTransientDbError(transient);
    return;
  }
  console.error("[server] FATAL uncaught exception - exiting so the supervisor can restart a clean process", error);
  setTimeout(() => process.exit(1), 100).unref();
});

main().catch((err) => {
  console.error("[server] fatal startup error", err);
  process.exit(1);
});
