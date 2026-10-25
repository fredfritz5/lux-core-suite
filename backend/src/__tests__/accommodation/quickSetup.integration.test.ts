import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { gateRouter } from "../../modules/businessUnits/businessUnitMiddleware.js";
import accommodationPropertyRoutes from "../../modules/businessUnits/definitions/accommodationPropertyRoutes.js";
import { generateLabels } from "../../modules/accommodation/quickSetupService.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "../security/testTenant.js";

// UX-5 — "I have 12 Standard Rooms and 8 Deluxe Rooms", in one step. Real
// PostgreSQL, real sessions, the real middleware chain over HTTP, and the
// real domain services; nothing about the write path is mocked.

describe("quick setup — label generation (pure)", () => {
  it("is exactly prefix + number: no padding, so what the owner types is what they get", () => {
    expect(generateLabels("SR-", 1, 3)).toEqual(["SR-1", "SR-2", "SR-3"]);
    expect(generateLabels("SR-", 9, 3)).toEqual(["SR-9", "SR-10", "SR-11"]);
  });
  it("runs plain room numbers when there is no prefix", () => {
    expect(generateLabels(undefined, 101, 3)).toEqual(["101", "102", "103"]);
    expect(generateLabels("", 98, 4)).toEqual(["98", "99", "100", "101"]);
    expect(generateLabels("K", 0, 2)).toEqual(["K0", "K1"]);
  });
});

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";
interface Actor {
  token: string;
}

async function login(tenantId: string, role: string, primaryPropertyId?: string): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  if (primaryPropertyId !== undefined) await createTestStaff(tenantId, { userId, primaryPropertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  return { token: jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" }) };
}

async function call(actor: Actor, method: string, path: string, body?: object) {
  const headers: Record<string, string> = { Authorization: `Bearer ${actor.token}` };
  if (body) headers["Content-Type"] = "application/json";
  return fetch(`${baseUrl}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
}

type QuickResult = { totalUnits: number; groups: { roomTypeId: string; roomTypeName: string; createdType: boolean; count: number; labels: string[] }[] };

describe("UX-5 quick setup (real Postgres)", { timeout: 60_000 }, () => {
  let tenantA: TestTenant;
  let P1: string;
  let P2: string;
  let ownerA: Actor;
  let gmP1: Actor;
  let gmP2: Actor;
  let housekeepingP1: Actor;
  let p2Type: string;
  let twinA: string;

  const roomCount = (propertyId: string, prefix: string) =>
    withTenant(tenantA.tenantId, (tx) => tx.room.count({ where: { propertyId, label: { startsWith: prefix } } }));
  const typeCount = (propertyId: string, name: string) => withTenant(tenantA.tenantId, (tx) => tx.roomType.count({ where: { propertyId, name } }));

  beforeAll(async () => {
    tenantA = await createTestTenant(2);
    [P1, P2] = tenantA.propertyIds;
    await installUnit(tenantA.tenantId, "accommodation", "ACTIVE", undefined, P1);
    await installUnit(tenantA.tenantId, "accommodation", "ACTIVE", undefined, P2);
    await withTenant(tenantA.tenantId, async (tx) => {
      p2Type = (await tx.roomType.create({ data: { tenantId: tenantA.tenantId, propertyId: P2, name: "P2 Suite", basePrice: 9000 } })).id;
      twinA = (await tx.roomType.create({ data: { tenantId: tenantA.tenantId, propertyId: P1, name: "Existing Twin", basePrice: 4000 } })).id;
      await tx.roomType.create({ data: { tenantId: tenantA.tenantId, propertyId: P1, name: "Doubled", basePrice: 1000 } });
      await tx.roomType.create({ data: { tenantId: tenantA.tenantId, propertyId: P1, name: "Doubled", basePrice: 2000 } });
    });
    ownerA = await login(tenantA.tenantId, "OWNER");
    gmP1 = await login(tenantA.tenantId, "GM", P1);
    gmP2 = await login(tenantA.tenantId, "GM", P2);
    housekeepingP1 = await login(tenantA.tenantId, "HOUSEKEEPING", P1);

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(gateRouter("accommodation", accommodationPropertyRoutes));
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error("[quick-setup test app] unhandled", err);
      res.status(500).json({ error: "Internal server error" });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    if (!tenantA) return;
    await withTenant(tenantA.tenantId, (tx) => tx.businessUnitInstallation.deleteMany({ where: { tenantId: tenantA.tenantId } }));
    await destroyTestTenant(tenantA.tenantId);
  }, 120_000);

  it("12 Standard Rooms + 8 Deluxe Rooms: creates the types and all 20 units, visible in the normal Units list, Hotel-eligible", async () => {
    const res = await call(gmP1, "POST", "/rooms/quick-setup", {
      propertyId: P1,
      groups: [
        { name: "QS Standard Room", basePrice: 6500, maxAdults: 2, maxChildren: 1, count: 12, labelPrefix: "QS-S-", startNumber: 1 },
        { name: "QS Deluxe Room", basePrice: 11000, maxAdults: 3, count: 8, labelPrefix: "QS-D-" },
      ],
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as QuickResult;
    expect(body.totalUnits).toBe(20);
    expect(body.groups.map((g) => [g.roomTypeName, g.createdType, g.count])).toEqual([["QS Standard Room", true, 12], ["QS Deluxe Room", true, 8]]);
    expect(body.groups[0].labels[0]).toBe("QS-S-1");
    expect(body.groups[0].labels[11]).toBe("QS-S-12");

    expect(await roomCount(P1, "QS-S-")).toBe(12);
    expect(await roomCount(P1, "QS-D-")).toBe(8);
    const std = await withTenant(tenantA.tenantId, (tx) => tx.roomType.findFirstOrThrow({ where: { propertyId: P1, name: "QS Standard Room" } }));
    expect([String(std.basePrice), std.maxAdults, std.maxChildren]).toEqual(["6500", 2, 1]);

    const list = (await (await call(gmP1, "GET", "/rooms")).json()) as { label: string; roomType: { name: string }; eligibleModels: string[]; propertyId: string }[];
    const mine = list.filter((r) => r.label.startsWith("QS-"));
    expect(mine).toHaveLength(20);
    expect(mine.every((r) => r.eligibleModels.includes("HOTEL_LODGE") && r.propertyId === P1)).toBe(true);
    expect(mine.filter((r) => r.roomType.name === "QS Deluxe Room")).toHaveLength(8);

    const audit = await withTenant(tenantA.tenantId, (tx) => tx.auditLog.findMany({ where: { action: "accommodation.quick_setup", propertyId: P1 } }));
    expect(audit).toHaveLength(1);
  });

  it("repeating the same request is refused and creates nothing more", async () => {
    const again = await call(gmP1, "POST", "/rooms/quick-setup", {
      propertyId: P1,
      groups: [{ name: "QS Standard Room", basePrice: 6500, count: 12, labelPrefix: "QS-S-", startNumber: 1 }],
    });
    expect(again.status).toBe(409);
    const body = (await again.json()) as { code: string; conflicts: string[] };
    expect(body.code).toBe("LABEL_CONFLICT");
    expect(body.conflicts).toContain("QS-S-1");
    expect(await roomCount(P1, "QS-S-")).toBe(12);
    expect(await typeCount(P1, "QS Standard Room")).toBe(1);
  });

  it("is all-or-nothing: a clash in a later group leaves NO new room type and NO rooms behind", async () => {
    const res = await call(gmP1, "POST", "/rooms/quick-setup", {
      propertyId: P1,
      groups: [
        { name: "AON Brand New Type", basePrice: 3000, count: 5, labelPrefix: "AON-" },
        { roomTypeId: twinA, count: 3, labelPrefix: "QS-S-", startNumber: 1 }, // collides with rooms made above
      ],
    });
    expect(res.status).toBe(409);
    expect(await typeCount(P1, "AON Brand New Type")).toBe(0);
    expect(await roomCount(P1, "AON-")).toBe(0);
  });

  it("repeats inside one request are caught as well", async () => {
    const res = await call(gmP1, "POST", "/rooms/quick-setup", {
      propertyId: P1,
      groups: [
        { roomTypeId: twinA, count: 2, labelPrefix: "RP-", startNumber: 1 },
        { roomTypeId: twinA, count: 2, labelPrefix: "RP-", startNumber: 2 },
      ],
    });
    expect(res.status).toBe(409);
    expect(await roomCount(P1, "RP-")).toBe(0);
  });

  it("an exact-name room type is REUSED, not duplicated; an ambiguous name is refused", async () => {
    const reuse = await call(gmP1, "POST", "/rooms/quick-setup", { propertyId: P1, groups: [{ name: "Existing Twin", basePrice: 99999, count: 2, labelPrefix: "TW-" }] });
    expect(reuse.status).toBe(201);
    const body = (await reuse.json()) as QuickResult;
    expect(body.groups[0]).toMatchObject({ roomTypeId: twinA, createdType: false, count: 2 });
    expect(await typeCount(P1, "Existing Twin")).toBe(1);
    // The existing rate is untouched by the (ignored) rate in the request.
    const rate = await withTenant(tenantA.tenantId, (tx) => tx.roomType.findUniqueOrThrow({ where: { id: twinA } }));
    expect(String(rate.basePrice)).toBe("4000");

    const ambiguous = await call(gmP1, "POST", "/rooms/quick-setup", { propertyId: P1, groups: [{ name: "Doubled", basePrice: 1, count: 1, labelPrefix: "AM-" }] });
    expect(ambiguous.status).toBe(409);
    expect(((await ambiguous.json()) as { code: string }).code).toBe("AMBIGUOUS_ROOM_TYPE");
    expect(await roomCount(P1, "AM-")).toBe(0);
  });

  it("property isolation: another property's room type is refused, a forged propertyId is refused, and the units stay in their own property", async () => {
    const foreignType = await call(gmP1, "POST", "/rooms/quick-setup", { propertyId: P1, groups: [{ roomTypeId: p2Type, count: 1, labelPrefix: "XP-" }] });
    expect(foreignType.status).toBe(400);
    expect(await roomCount(P1, "XP-")).toBe(0);
    expect(await roomCount(P2, "XP-")).toBe(0);

    const forged = await call(gmP1, "POST", "/rooms/quick-setup", { propertyId: P2, groups: [{ name: "Forged", basePrice: 100, count: 1, labelPrefix: "FG-" }] });
    expect(forged.status).toBe(403);
    expect(await roomCount(P2, "FG-")).toBe(0);

    // P2's own GM adds units to P2; P1 never sees them and the reverse.
    const p2 = await call(gmP2, "POST", "/rooms/quick-setup", { propertyId: P2, groups: [{ name: "P2 New Type", basePrice: 8000, count: 3, labelPrefix: "P2N-" }] });
    expect(p2.status).toBe(201);
    const asP1 = (await (await call(gmP1, "GET", "/rooms")).json()) as { label: string }[];
    expect(asP1.some((r) => r.label.startsWith("P2N-"))).toBe(false);
    expect(await roomCount(P2, "QS-")).toBe(0);
    // An Owner viewing P1 explicitly adds to P1 only.
    const owner = await call(ownerA, "POST", `/rooms/quick-setup?propertyId=${P1}`, { propertyId: P1, groups: [{ roomTypeId: twinA, count: 1, labelPrefix: "OW-" }] });
    expect(owner.status).toBe(201);
    expect(await roomCount(P1, "OW-")).toBe(1);
    expect(await roomCount(P2, "OW-")).toBe(0);
  });

  it("a role without inventory permission is refused; bad input is a 400, never a 500", async () => {
    const denied = await call(housekeepingP1, "POST", "/rooms/quick-setup", { propertyId: P1, groups: [{ roomTypeId: twinA, count: 1, labelPrefix: "HK-" }] });
    expect(denied.status).toBe(403);
    expect(await roomCount(P1, "HK-")).toBe(0);

    for (const groups of [
      [],
      [{ roomTypeId: twinA, count: 0 }],
      [{ roomTypeId: twinA, count: 201 }],
      [{ count: 2 }], // neither a type nor a name
      [{ roomTypeId: twinA, name: "Both", basePrice: 1, count: 2 }], // both
      [{ name: "No rate", count: 2 }],
      [{ roomTypeId: twinA, count: 1, labelPrefix: "bad\u0001" }],
      [{ roomTypeId: twinA, count: 150 }, { roomTypeId: twinA, count: 100, labelPrefix: "B-" }], // 250 > 200 in total
    ]) {
      const res = await call(gmP1, "POST", "/rooms/quick-setup", { propertyId: P1, groups });
      expect(res.status, JSON.stringify(groups)).toBe(400);
    }
  });
});
