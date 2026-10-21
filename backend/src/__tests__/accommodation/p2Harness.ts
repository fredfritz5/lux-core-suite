import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { PrismaClient } from "@prisma/client";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { authenticate } from "../../modules/auth/authService.js";
import { BUSINESS_UNITS } from "../../modules/businessUnits/registry.js";
import publicRoutes from "../../modules/public/publicRoutes.js";
import accommodationOwnerRoutes from "../../modules/accommodation/accommodationOwnerRoutes.js";
import { createTestStaff, createTestUser } from "../security/testTenant.js";

// P2 Package 1 — shared real-database harness. Same discipline as every
// suite since Phase 1.1: no mocked Prisma, real RLS (app_user), real Session
// rows, the real Accommodation router chain (gateRouter → requireAuth →
// attachPropertyContext → requireBusinessUnit → route permission). vitest's
// global setup has already proved the target is the disposable test DB.

const PASSWORD = "password123";

export interface Actor {
  token: string;
  userId: string;
  staffId: string | null;
  role: string;
}

export async function login(tenantId: string, role: string, staff: { propertyId: string | null } | "none"): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = staff === "none" ? null : await createTestStaff(tenantId, { userId, primaryPropertyId: staff.propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  const token = jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" });
  return { token, userId, staffId, role };
}

export interface Harness {
  baseUrl: string;
  call: (actor: Actor | null, method: string, path: string, body?: object, headers?: Record<string, string>) => Promise<Response>;
  close: () => Promise<void>;
}

// Mounts every Accommodation router exactly as server.ts does (through the
// Business Unit definition), plus the public router.
export async function startHarness(): Promise<Harness> {
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  const accommodation = BUSINESS_UNITS.find((u) => u.id === "accommodation")!;
  accommodation.routers.forEach((r) => app.use(r));
  app.use(accommodationOwnerRoutes);
  app.use(publicRoutes);
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error("[p2 test app] unhandled", err);
    res.status(500).json({ error: "Internal server error" });
  });
  let server: Server;
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  const baseUrl = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  return {
    baseUrl,
    async call(actor, method, path, body, headers = {}) {
      const h: Record<string, string> = { ...headers };
      if (actor) h.Authorization = `Bearer ${actor.token}`;
      let payload: string | undefined;
      if (body) {
        h["Content-Type"] = "application/json";
        payload = JSON.stringify(body);
      }
      return fetch(`${baseUrl}${path}`, { method, headers: h, body: payload });
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

// The test DB's table owner (BYPASSRLS), used only to prove database-level
// guards independently of RLS. Refuses to run anywhere but the disposable
// test database.
export async function ownerConnection(): Promise<PrismaClient> {
  const migrator = new PrismaClient({ datasourceUrl: process.env.DIRECT_DATABASE_URL });
  const [identity] = await migrator.$queryRawUnsafe<Array<{ db: string; env: string }>>(
    "select current_database() as db, (select environment from hc_safety.database_identity) as env",
  );
  if (identity.db !== "hospitality_core_test" || identity.env !== "disposable-test") {
    await migrator.$disconnect();
    throw new Error(`refusing: owner connection is ${identity.db}/${identity.env}, not the disposable test DB`);
  }
  return migrator;
}

let seq = 0;
export function uniq(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}-${Math.random().toString(36).slice(2, 6)}`;
}

export async function createRoomType(tenantId: string, propertyId: string, basePrice = 100): Promise<string> {
  return withTenant(tenantId, async (tx) => (await tx.roomType.create({ data: { tenantId, propertyId, name: uniq("Type"), basePrice } })).id);
}

export async function createRoom(
  tenantId: string,
  propertyId: string,
  roomTypeId: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  return withTenant(tenantId, async (tx) => (await tx.room.create({ data: { tenantId, propertyId, roomTypeId, label: uniq("U"), ...extra } })).id);
}

export function isoDate(daysFromToday: number): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

export function dateOnly(daysFromToday: number): Date {
  return new Date(`${isoDate(daysFromToday)}T00:00:00.000Z`);
}
