import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit, setStatus } from "../../modules/businessUnits/businessUnitService.js";
import { gateRouter } from "../../modules/businessUnits/businessUnitMiddleware.js";
import accommodationPropertyRoutes from "../../modules/businessUnits/definitions/accommodationPropertyRoutes.js";
import importRoutes from "../../modules/imports/importRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "../security/testTenant.js";
import { filledAccommodation, type FillOptions } from "./importTestHelpers.js";

// Import-II — confirmation + persistence of the Accommodation workbook.
// Real PostgreSQL (RLS-enforced app_user), real sessions, the REAL
// middleware chain over HTTP, and the REAL domain services (createRoomType,
// createUnits). The single mock below delegates to the real createUnits and
// only misbehaves for one designated label, which is how failure, rollback,
// per-row isolation and resume are proven against a real database instead of
// being asserted by reading code.

const hooks = vi.hoisted(() => ({ failLabel: null as string | null }));
vi.mock("../../modules/accommodation/unitService.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../modules/accommodation/unitService.js")>();
  return {
    ...actual,
    createUnits: (input: Parameters<typeof actual.createUnits>[0], tx?: Parameters<typeof actual.createUnits>[1]) => {
      if (hooks.failLabel && input.labels.includes(hooks.failLabel)) throw new Error("simulated storage failure");
      return actual.createUnits(input, tx);
    },
  };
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

async function call(actor: Actor, method: string, path: string, body?: FormData | object) {
  const headers: Record<string, string> = { Authorization: `Bearer ${actor.token}` };
  let payload: BodyInit | undefined;
  if (body instanceof FormData) payload = body;
  else if (body) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  return fetch(`${baseUrl}${path}`, { method, headers, body: payload });
}

function form(buffer: Buffer): FormData {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "accommodation.xlsx");
  return fd;
}

type JobJson = {
  id: string;
  status: string;
  createRows: number;
  duplicateRows: number;
  errorRows: number;
  confirmedAt: string | null;
  completedAt: string | null;
  execution: null | {
    total: number;
    counts: Record<string, number>;
    rows: { sheetId: string; rowNumber: number; label: string; status: string; errorCode: string | null; errorMessage: string | null; attemptCount: number; createdRecordId: string | null }[];
  };
};

async function validate(actor: Actor, propertyId: string | undefined, options: FillOptions | Buffer): Promise<JobJson> {
  const buffer = Buffer.isBuffer(options) ? options : await filledAccommodation(options);
  const res = await call(actor, "POST", `/imports/ACCOMMODATION/validate${propertyId ? `?propertyId=${propertyId}` : ""}`, form(buffer));
  expect(res.status).toBe(201);
  return (await res.json()) as JobJson;
}

async function confirm(actor: Actor, jobId: string, acknowledge = false, qs = "") {
  return call(actor, "POST", `/imports/jobs/${jobId}/confirm${qs}`, acknowledge ? { acknowledgeExcludedRows: true } : {});
}

async function readJob(actor: Actor, jobId: string, qs = ""): Promise<JobJson> {
  const res = await call(actor, "GET", `/imports/jobs/${jobId}${qs}`);
  expect(res.status).toBe(200);
  return (await res.json()) as JobJson;
}

describe("Import-II — Accommodation confirm + persist (real Postgres)", { timeout: 90_000 }, () => {
  let tenantA: TestTenant;
  let tenantB: TestTenant;
  let P1: string;
  let P2: string;
  let ownerA: Actor;
  let gmP1: Actor;
  let gmP2: Actor;
  let housekeepingP1: Actor;
  let ownerB: Actor;

  const roomsAt = (tenantId: string, propertyId: string, labels: string[]) =>
    withTenant(tenantId, (tx) => tx.room.findMany({ where: { propertyId, label: { in: labels } }, include: { roomType: true }, orderBy: { label: "asc" } }));
  const auditCount = (tenantId: string, action: string) => withTenant(tenantId, (tx) => tx.auditLog.count({ where: { action } }));

  beforeAll(async () => {
    tenantA = await createTestTenant(2);
    tenantB = await createTestTenant(1);
    [P1, P2] = tenantA.propertyIds;
    await installUnit(tenantA.tenantId, "accommodation", "ACTIVE", undefined, P1);
    await installUnit(tenantA.tenantId, "accommodation", "ACTIVE", undefined, P2);
    await installUnit(tenantB.tenantId, "accommodation");
    await withTenant(tenantB.tenantId, (tx) =>
      tx.roomType.create({ data: { tenantId: tenantB.tenantId, propertyId: tenantB.propertyIds[0], name: "Tenant B Suite", basePrice: 20000 } }),
    );
    ownerA = await login(tenantA.tenantId, "OWNER");
    gmP1 = await login(tenantA.tenantId, "GM", P1);
    gmP2 = await login(tenantA.tenantId, "GM", P2);
    housekeepingP1 = await login(tenantA.tenantId, "HOUSEKEEPING", P1);
    ownerB = await login(tenantB.tenantId, "OWNER");

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(importRoutes);
    app.use(gateRouter("accommodation", accommodationPropertyRoutes));
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error("[import-ii test app] unhandled", err);
      res.status(500).json({ error: "Internal server error" });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    hooks.failLabel = null;
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    for (const t of [tenantA, tenantB]) {
      if (!t) continue;
      await withTenant(t.tenantId, (tx) => tx.businessUnitInstallation.deleteMany({ where: { tenantId: t.tenantId } }));
      await destroyTestTenant(t.tenantId);
    }
  }, 120_000);

  // ---------------------------------------------------------------- the core promise

  it("a preview creates nothing; confirming creates exactly the previewed records, through the shared services, visible in the normal Units API", async () => {
    const job = await validate(gmP1, undefined, {
      roomTypes: [
        ["Core Standard", 8500, "Standard", 2, 1, "Garden side"],
        ["Core Deluxe", 12500, "Deluxe", 3, 2],
      ],
      rooms: [
        ["C-101", "Core Standard", "1", "East"],
        ["C-102", "Core Standard", "1", "East"],
        ["C-201", "Core Deluxe", "2"],
      ],
    });
    expect(job.status).toBe("VALIDATED");
    expect(job.execution).toBeNull();
    // Preview is not an import: nothing exists yet.
    expect(await roomsAt(tenantA.tenantId, P1, ["C-101", "C-102", "C-201"])).toHaveLength(0);

    const createdBefore = await auditCount(tenantA.tenantId, "unit.created");
    const typeAuditBefore = await auditCount(tenantA.tenantId, "room_type.created");
    const res = await confirm(gmP1, job.id);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { alreadyConfirmed: boolean; job: JobJson };
    expect(body.alreadyConfirmed).toBe(false);
    expect(body.job.status).toBe("COMPLETED");
    expect(body.job.confirmedAt).toBeTruthy();
    expect(body.job.completedAt).toBeTruthy();
    expect(body.job.execution!.counts).toMatchObject({ SUCCEEDED: 5, FAILED: 0, EXCLUDED: 0, PENDING: 0 });

    // Actually persisted, in the right property, linked to the right type.
    const rooms = await roomsAt(tenantA.tenantId, P1, ["C-101", "C-102", "C-201"]);
    expect(rooms.map((r) => [r.label, r.roomType.name, r.floor, r.wing, r.propertyId])).toEqual([
      ["C-101", "Core Standard", "1", "East", P1],
      ["C-102", "Core Standard", "1", "East", P1],
      ["C-201", "Core Deluxe", "2", null, P1],
    ]);
    const std = rooms[0].roomType;
    expect(String(std.basePrice)).toBe("8500");
    expect(std.maxAdults).toBe(2);
    expect(std.maxChildren).toBe(1);
    expect(std.category).toBe("STANDARD");
    // The ledger points at the real records.
    const ledgerIds = body.job.execution!.rows.filter((r) => r.sheetId === "ROOMS").map((r) => r.createdRecordId);
    expect(ledgerIds.sort()).toEqual(rooms.map((r) => r.id).sort());

    // Same audit trail as hand-entered inventory + the job's own events.
    expect(await auditCount(tenantA.tenantId, "unit.created")).toBe(createdBefore + 3);
    expect(await auditCount(tenantA.tenantId, "room_type.created")).toBe(typeAuditBefore + 2);
    const jobEvents = await withTenant(tenantA.tenantId, (tx) => tx.auditLog.findMany({ where: { resourceId: job.id }, select: { action: true } }));
    expect(jobEvents.map((e) => e.action).sort()).toEqual(["import.completed", "import.confirmed"]);

    // The normal Units interface (GET /rooms) shows them, with Hotel eligibility.
    const list = (await (await call(gmP1, "GET", "/rooms")).json()) as { label: string; roomType: { name: string }; eligibleModels: string[] }[];
    const imported = list.filter((r) => r.label.startsWith("C-"));
    expect(imported.map((r) => r.label).sort()).toEqual(["C-101", "C-102", "C-201"]);
    expect(imported.every((r) => r.eligibleModels.includes("HOTEL_LODGE"))).toBe(true);
  });

  it("confirming twice, or twice at once, creates records exactly once", async () => {
    const job = await validate(gmP1, undefined, { roomTypes: [["Race Type", 5000]], rooms: [["R-1", "Race Type"], ["R-2", "Race Type"], ["R-3", "Race Type"]] });
    const [a, b] = await Promise.all([confirm(gmP1, job.id), confirm(gmP1, job.id)]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect((await roomsAt(tenantA.tenantId, P1, ["R-1", "R-2", "R-3"])).length).toBe(3);
    const roomTypes = await withTenant(tenantA.tenantId, (tx) => tx.roomType.count({ where: { propertyId: P1, name: "Race Type" } }));
    expect(roomTypes).toBe(1);

    const again = await confirm(gmP1, job.id);
    expect(again.status).toBe(200);
    expect(((await again.json()) as { alreadyConfirmed: boolean }).alreadyConfirmed).toBe(true);
    expect((await roomsAt(tenantA.tenantId, P1, ["R-1", "R-2", "R-3"])).length).toBe(3);
    const ledger = await withTenant(tenantA.tenantId, (tx) => tx.importRowResult.count({ where: { importJobId: job.id } }));
    expect(ledger).toBe(4);
  });

  it("importing the same workbook again does not create duplicates (previewed as duplicates, confirm refused as nothing to import)", async () => {
    const options: FillOptions = { roomTypes: [["Dup Type", 7000]], rooms: [["D-1", "Dup Type"], ["D-2", "Dup Type"]] };
    const first = await validate(gmP1, undefined, options);
    expect((await confirm(gmP1, first.id)).status).toBe(201);

    const second = await validate(gmP1, undefined, options);
    expect(second.createRows).toBe(0);
    expect(second.duplicateRows).toBe(3);
    const res = await confirm(gmP1, second.id);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("NOTHING_TO_IMPORT");

    expect((await roomsAt(tenantA.tenantId, P1, ["D-1", "D-2"])).length).toBe(2);
    expect(await withTenant(tenantA.tenantId, (tx) => tx.roomType.count({ where: { propertyId: P1, name: "Dup Type" } }))).toBe(1);
    // The refused job stayed VALIDATED and wrote no ledger rows.
    expect((await readJob(gmP1, second.id)).status).toBe("VALIDATED");
    expect(await withTenant(tenantA.tenantId, (tx) => tx.importRowResult.count({ where: { importJobId: second.id } }))).toBe(0);
  });

  // ---------------------------------------------------------------- bad rows

  it("rows with errors are never written; confirming needs an explicit acknowledgement; valid rows still import", async () => {
    const job = await validate(gmP1, undefined, {
      roomTypes: [["Mix Good", 6000], ["Mix Twice", 6000], ["Mix Twice", 6500]],
      rooms: [
        ["M-1", "Mix Good"],
        ["M-2", "Mix Twice"], // ambiguous: workbook defines it twice
        ["M-3", "Nope Type"], // missing
        ["M-4", "Tenant B Suite"], // another organization's type: invisible
        ["M-5", "Mix Good"],
        ["M-5", "Mix Good"], // duplicate label inside the workbook
      ],
    });
    expect(job.errorRows).toBeGreaterThan(0);

    const refused = await confirm(gmP1, job.id);
    expect(refused.status).toBe(409);
    const refusedBody = (await refused.json()) as { code: string; rowsToCreate: number; rowsWithErrors: number };
    expect(refusedBody.code).toBe("ACKNOWLEDGEMENT_REQUIRED");
    expect(refusedBody.rowsToCreate).toBe(2);
    expect(await roomsAt(tenantA.tenantId, P1, ["M-1", "M-2", "M-3", "M-4", "M-5"])).toHaveLength(0);
    expect((await readJob(gmP1, job.id)).status).toBe("VALIDATED");

    const ok = await confirm(gmP1, job.id, true);
    expect(ok.status).toBe(201);
    const done = ((await ok.json()) as { job: JobJson }).job;
    expect(done.status).toBe("COMPLETED_WITH_ERRORS");
    expect((await roomsAt(tenantA.tenantId, P1, ["M-1", "M-2", "M-3", "M-4", "M-5"])).map((r) => r.label)).toEqual(["M-1"]);
    const byLabel = new Map(done.execution!.rows.filter((r) => r.sheetId === "ROOMS").map((r) => [`${r.label}#${r.rowNumber}`, r]));
    expect([...byLabel.values()].filter((r) => r.status === "EXCLUDED")).toHaveLength(5);
    expect(done.execution!.rows.find((r) => r.label === "M-3")!.errorMessage).toMatch(/Nope Type/);
    // Another tenant's room type was unreachable: no room anywhere uses it.
    expect(await withTenant(tenantA.tenantId, (tx) => tx.room.count({ where: { roomType: { name: "Tenant B Suite" } } }))).toBe(0);
  });

  it("a stale preview never authorizes a write: records that changed since the check are re-validated at confirm time", async () => {
    // Existing parent that disappears between preview and confirmation.
    const parent = await withTenant(tenantA.tenantId, (tx) =>
      tx.roomType.create({ data: { tenantId: tenantA.tenantId, propertyId: P1, name: "Vanishing Type", basePrice: 4000 } }),
    );
    const preview = await validate(gmP1, undefined, { rooms: [["S-10", "Vanishing Type"], ["S-11", "Vanishing Type"]] });
    expect(preview.createRows).toBe(2);
    // Meanwhile S-11 is created by hand, and the parent type is removed.
    await withTenant(tenantA.tenantId, async (tx) => {
      const other = await tx.roomType.create({ data: { tenantId: tenantA.tenantId, propertyId: P1, name: "Hand Made Type", basePrice: 4000 } });
      await tx.room.create({ data: { tenantId: tenantA.tenantId, propertyId: P1, roomTypeId: other.id, label: "S-11" } });
      await tx.roomType.delete({ where: { id: parent.id } });
    });
    const res = await confirm(gmP1, preview.id, true);
    // S-10 is no longer valid (type gone) and S-11 now exists: nothing valid left to create.
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("NOTHING_TO_IMPORT");
    expect(await roomsAt(tenantA.tenantId, P1, ["S-10"])).toHaveLength(0);
    expect((await roomsAt(tenantA.tenantId, P1, ["S-11"])).map((r) => r.roomType.name)).toEqual(["Hand Made Type"]); // untouched
  });

  it("an expired preview cannot be confirmed", async () => {
    const job = await validate(gmP1, undefined, { roomTypes: [["Expired Type", 3000]] });
    await withTenant(tenantA.tenantId, (tx) => tx.importJob.update({ where: { id: job.id }, data: { expiresAt: new Date(Date.now() - 60_000) } }));
    const res = await confirm(gmP1, job.id);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("NOT_CONFIRMABLE");
    expect(await withTenant(tenantA.tenantId, (tx) => tx.roomType.count({ where: { name: "Expired Type" } }))).toBe(0);
  });

  // ---------------------------------------------------------------- failure, rollback, resume

  it("a failing row rolls its batch back, the other rows still import, and resume fixes only the failed row without duplicates", async () => {
    const labels = Array.from({ length: 12 }, (_, i) => `F-${String(i + 1).padStart(2, "0")}`);
    const job = await validate(gmP1, undefined, { roomTypes: [["Fail Type", 4500]], rooms: labels.map((l) => [l, "Fail Type"]) });
    const unitAuditBefore = await auditCount(tenantA.tenantId, "unit.created");

    hooks.failLabel = "F-05";
    const res = await confirm(gmP1, job.id);
    hooks.failLabel = null;
    expect(res.status).toBe(201);
    const partial = ((await res.json()) as { job: JobJson }).job;
    expect(partial.status).toBe("COMPLETED_WITH_ERRORS");
    expect(partial.execution!.counts).toMatchObject({ SUCCEEDED: 12, FAILED: 1, PENDING: 0 }); // 1 type + 11 rooms ok, 1 room failed

    // Atomic: the rooms created earlier in the failed batch were rolled back
    // and re-created exactly once; F-05 does not exist.
    const present = await roomsAt(tenantA.tenantId, P1, labels);
    expect(present.map((r) => r.label)).toEqual(labels.filter((l) => l !== "F-05"));
    expect(await auditCount(tenantA.tenantId, "unit.created")).toBe(unitAuditBefore + 11); // no audit rows left over from the rolled-back attempt
    const failed = partial.execution!.rows.find((r) => r.status === "FAILED")!;
    expect(failed.label).toBe("F-05");
    expect(failed.errorCode).toBe("UNEXPECTED");
    expect(failed.errorMessage).not.toMatch(/simulated|stack|prisma/i); // no internals leak

    // Resume (explicit): the fault is gone; only the failed row is retried.
    const resumed = await call(gmP1, "POST", `/imports/jobs/${job.id}/resume`, {});
    expect(resumed.status).toBe(200);
    const finished = ((await resumed.json()) as { job: JobJson }).job;
    expect(finished.status).toBe("COMPLETED");
    expect((await roomsAt(tenantA.tenantId, P1, labels)).length).toBe(12);
    expect(await auditCount(tenantA.tenantId, "unit.created")).toBe(unitAuditBefore + 12);
    expect(finished.execution!.rows.find((r) => r.label === "F-05")!.attemptCount).toBe(2);
    expect(finished.execution!.rows.find((r) => r.label === "F-01")!.attemptCount).toBe(1); // never touched again

    // A finished job cannot be resumed.
    expect((await call(gmP1, "POST", `/imports/jobs/${job.id}/resume`, {})).status).toBe(409);
  });

  it("resuming an interrupted job never duplicates a record that already exists", async () => {
    const job = await validate(gmP1, undefined, { roomTypes: [["Crash Type", 4000]], rooms: [["X-1", "Crash Type"], ["X-2", "Crash Type"], ["X-3", "Crash Type"]] });
    expect((await confirm(gmP1, job.id)).status).toBe(201);
    // Simulate the worst case: the job was cut off with rows still marked
    // PENDING — one of them for a room that in fact already exists.
    await withTenant(tenantA.tenantId, async (tx) => {
      await tx.importRowResult.updateMany({ where: { importJobId: job.id, label: { in: ["X-2", "X-3"] } }, data: { status: "PENDING", createdRecordId: null } });
      await tx.room.deleteMany({ where: { propertyId: P1, label: "X-3" } });
      await tx.importJob.update({ where: { id: job.id }, data: { status: "IMPORTING", completedAt: null } });
    });
    const res = await call(gmP1, "POST", `/imports/jobs/${job.id}/resume`, {});
    expect(res.status).toBe(200);
    const done = ((await res.json()) as { job: JobJson }).job;
    expect(done.status).toBe("COMPLETED");
    const x = await roomsAt(tenantA.tenantId, P1, ["X-1", "X-2", "X-3"]);
    expect(x.map((r) => r.label)).toEqual(["X-1", "X-2", "X-3"]); // X-2 not duplicated, X-3 recreated
    expect(done.execution!.rows.find((r) => r.label === "X-2")!.status).toBe("SKIPPED_DUPLICATE");
    expect(done.execution!.rows.find((r) => r.label === "X-3")!.status).toBe("SUCCEEDED");
  });

  // ---------------------------------------------------------------- authorization & isolation

  it("only someone who could create these records by hand can confirm, and only for their own property and organization", async () => {
    const job = await validate(gmP1, undefined, { roomTypes: [["Auth Type", 5000]], rooms: [["A-1", "Auth Type"]] });

    // Wrong permission, wrong branch, wrong organization: all indistinguishable from "no such import".
    expect((await confirm(housekeepingP1, job.id)).status).toBe(404);
    expect((await confirm(gmP2, job.id)).status).toBe(404);
    expect((await confirm(ownerB, job.id)).status).toBe(404);
    // An unrestricted Owner who switched to the OTHER property cannot act on it either.
    expect((await confirm(ownerA, job.id, false, `?propertyId=${P2}`)).status).toBe(404);
    expect(await roomsAt(tenantA.tenantId, P1, ["A-1"])).toHaveLength(0);

    // Business unit switched off at that property between preview and confirm.
    await setStatus(tenantA.tenantId, "accommodation", "SUSPENDED", P1);
    expect((await confirm(gmP1, job.id)).status).toBe(404);
    await setStatus(tenantA.tenantId, "accommodation", "ACTIVE", P1);
    expect(await roomsAt(tenantA.tenantId, P1, ["A-1"])).toHaveLength(0);

    // The rightful actor still can; everything lands only at P1.
    expect((await confirm(ownerA, job.id, false, `?propertyId=${P1}`)).status).toBe(201);
    expect(await roomsAt(tenantA.tenantId, P1, ["A-1"])).toHaveLength(1);
    expect(await roomsAt(tenantA.tenantId, P2, ["A-1"])).toHaveLength(0);
    expect(await withTenant(tenantA.tenantId, (tx) => tx.roomType.count({ where: { propertyId: P2, name: "Auth Type" } }))).toBe(0);
    // Another organization cannot see the result either.
    expect((await call(ownerB, "GET", `/imports/jobs/${job.id}`)).status).toBe(404);
    expect((await call(ownerB, "GET", `/imports/jobs/${job.id}/results.csv`)).status).toBe(404);
  });

  it("imported units are isolated to the property they were imported into", async () => {
    const job = await validate(gmP2, undefined, { roomTypes: [["P2 Import Type", 9000]], rooms: [["P2-1", "P2 Import Type"]] });
    expect((await confirm(gmP2, job.id)).status).toBe(201);
    const asP2 = (await (await call(gmP2, "GET", "/rooms")).json()) as { label: string }[];
    const asP1 = (await (await call(gmP1, "GET", "/rooms")).json()) as { label: string }[];
    expect(asP2.map((r) => r.label)).toContain("P2-1");
    expect(asP1.map((r) => r.label)).not.toContain("P2-1");
    // P1's GM cannot even open P2's import.
    expect((await call(gmP1, "GET", `/imports/jobs/${job.id}`)).status).toBe(404);
  });

  it("workbooks that are still validate-only refuse to execute", async () => {
    const job = await withTenant(tenantA.tenantId, async (tx) => {
      const user = await tx.user.findFirstOrThrow({ where: { tenantId: tenantA.tenantId, role: "OWNER" } });
      return tx.importJob.create({
        data: {
          tenantId: tenantA.tenantId,
          propertyId: null,
          businessUnitId: null,
          workbookType: "SUPPLIERS",
          templateVersion: "SUPPLIERS-1",
          initiatedByUserId: user.id,
          status: "VALIDATED",
          fileName: "suppliers.xlsx",
          fileSizeBytes: 1,
          fileHash: "x".repeat(64),
          previewPayload: { formatVersion: 2, sheets: [] },
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });
    });
    const res = await confirm(ownerA, job.id);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe("NOT_EXECUTABLE");
  });

  it("the catalog says honestly that only Accommodation can execute", async () => {
    const res = await call(ownerA, "GET", `/imports/templates?propertyId=${P1}`);
    const catalog = (await res.json()) as { workbooks: { id: string; readiness: { execution: boolean } }[]; master: { readiness: { execution: boolean } } };
    expect(catalog.workbooks.filter((w) => w.readiness.execution).map((w) => w.id)).toEqual(["ACCOMMODATION"]);
    expect(catalog.master.readiness.execution).toBe(false);
  });

  it("the ledger is protected by row-level security", async () => {
    const mine = await withTenant(tenantA.tenantId, (tx) => tx.importRowResult.count());
    expect(mine).toBeGreaterThan(0);
    expect(await withTenant(tenantB.tenantId, (tx) => tx.importRowResult.count())).toBe(0);
    // No tenant context at all: the policy shows nothing.
    const rows = await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM import_row_results`;
    expect(Number(rows[0].n)).toBe(0);
    // Inserting a row that claims another tenant is refused by the policy.
    await expect(
      withTenant(tenantB.tenantId, (tx) =>
        tx.importRowResult.create({ data: { tenantId: tenantA.tenantId, importJobId: "x", sheetId: "ROOMS", sheetName: "Rooms", rowNumber: 2, targetEntity: "Room", label: "x" } }),
      ),
    ).rejects.toThrow();
  });

  it("the downloadable result report neutralizes spreadsheet formulas in what it echoes", async () => {
    const job = await validate(gmP1, undefined, { roomTypes: [["Csv Type", 3000]], rooms: [["=1+1", "Csv Type"], ["CSV-1", "Csv Type"]] });
    expect((await confirm(gmP1, job.id, true)).status).toBe(201);
    const res = await call(gmP1, "GET", `/imports/jobs/${job.id}/results.csv`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/csv/);
    const csv = await res.text();
    expect(csv).toContain("CSV-1");
    expect(csv).not.toMatch(/(^|,)"=1\+1"/m);
    expect(csv).toContain("\"'=1+1\"");
  });

  // ---------------------------------------------------------------- hotel compatibility

  it("manual Room Type and Room creation (the screens existing hotels use) still behaves exactly as before", async () => {
    const type = await call(gmP1, "POST", "/room-types", { propertyId: P1, name: "Manual Type", basePrice: 4200 });
    expect(type.status).toBe(201);
    const typeBody = (await type.json()) as { id: string; propertyId: string };
    expect(typeBody.propertyId).toBe(P1);
    // A branch-restricted user naming another branch is refused outright
    // (attachPropertyContext), and nothing is written.
    const forged = await call(gmP1, "POST", "/room-types", { propertyId: P2, name: "Forged Type", basePrice: 4200 });
    expect(forged.status).toBe(403);
    expect(await withTenant(tenantA.tenantId, (tx) => tx.roomType.count({ where: { name: "Forged Type" } }))).toBe(0);

    const room = await call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: typeBody.id, label: "MAN-1" });
    expect(room.status).toBe(201);
    expect((await call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: typeBody.id, label: "MAN-1" })).status).toBe(409);
    const bulk = await call(gmP1, "POST", "/rooms/bulk", { propertyId: P1, roomTypeId: typeBody.id, labels: ["MAN-2", "MAN-3"] });
    expect(bulk.status).toBe(201);
    // An imported label collides with a manual create exactly like a manual one would.
    expect((await call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: typeBody.id, label: "C-101" })).status).toBe(409);
  });
});
