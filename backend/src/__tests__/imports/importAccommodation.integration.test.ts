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
import { installUnit, setStatus } from "../../modules/businessUnits/businessUnitService.js";
import { gateRouter } from "../../modules/businessUnits/businessUnitMiddleware.js";
import accommodationPropertyRoutes from "../../modules/businessUnits/definitions/accommodationPropertyRoutes.js";
import importRoutes from "../../modules/imports/importRoutes.js";
import { deleteProperty } from "../../modules/tenants/propertyService.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "../security/testTenant.js";
import { filledAccommodation, type FillOptions } from "./importTestHelpers.js";

// Import-I — real-PostgreSQL integration tests (same discipline as the
// Phase 1.1 / WP-1..7 suites: no mocked Prisma, real RLS-enforced
// app_user connection, real sessions, cleaned up afterwards). Requests go
// through the REAL middleware chain (requireAuth -> attachPropertyContext
// -> per-workbook authorization -> multer -> pipeline) on an in-process
// Express app, so property forging, branch isolation, BU gating, and
// permission checks are proven end to end, not just at the service layer.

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
  const token = jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" });
  return { token };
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

function form(buffer: Buffer, name = "accommodation.xlsx"): FormData {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), name);
  return fd;
}

async function upload(actor: Actor, propertyId: string | undefined, options: FillOptions | Buffer, name?: string) {
  const buffer = Buffer.isBuffer(options) ? options : await filledAccommodation(options);
  const qs = propertyId ? `?propertyId=${propertyId}` : "";
  return call(actor, "POST", `/imports/ACCOMMODATION/validate${qs}`, form(buffer, name));
}

type PreviewRowJson = { rowNumber: number; outcome: string; resolution?: string; values: Record<string, unknown> };
type JobJson = {
  id: string;
  status: string;
  propertyId: string | null;
  totalRows: number;
  createRows: number;
  duplicateRows: number;
  errorRows: number;
  previewPayload: { sheets: { sheetId: string; rows: PreviewRowJson[] }[] } | null;
  issues: { sheetName: string | null; rowNumber: number | null; code: string; severity: string; message: string }[];
};

function row(job: JobJson, sheetId: string, rowNumber: number): PreviewRowJson {
  return job.previewPayload!.sheets.find((s) => s.sheetId === sheetId)!.rows.find((r) => r.rowNumber === rowNumber)!;
}
function issueCodes(job: JobJson, sheetName: string, rowNumber: number): string[] {
  return job.issues.filter((i) => i.sheetName === sheetName && i.rowNumber === rowNumber).map((i) => i.code);
}

async function operationalCounts(tenantId: string) {
  return withTenant(tenantId, async (tx) => ({
    roomTypes: await tx.roomType.count(),
    rooms: await tx.room.count(),
  }));
}

describe("Import-I — Accommodation validation, preview persistence, and isolation (real Postgres)", { timeout: 30_000 }, () => {
  let tenantA: TestTenant; // P1 (accommodation active), P2 (accommodation active)
  let tenantB: TestTenant; // separate organization, accommodation active
  let tenantC: TestTenant; // no accommodation installed at all
  let P1: string;
  let P2: string;
  let ownerA: Actor; // unrestricted
  let gmP1: Actor; // restricted to P1, has "properties"
  let gmP2: Actor; // restricted to P2, has "properties"
  let housekeepingP1: Actor; // restricted to P1, lacks "properties"
  let ownerB: Actor;
  let ownerC: Actor;

  beforeAll(async () => {
    tenantA = await createTestTenant(2);
    tenantB = await createTestTenant(1);
    tenantC = await createTestTenant(1);
    [P1, P2] = tenantA.propertyIds;
    await installUnit(tenantA.tenantId, "accommodation", "ACTIVE", undefined, P1);
    await installUnit(tenantA.tenantId, "accommodation", "ACTIVE", undefined, P2);
    await installUnit(tenantB.tenantId, "accommodation");

    await withTenant(tenantA.tenantId, async (tx) => {
      const existingDeluxe = await tx.roomType.create({ data: { tenantId: tenantA.tenantId, propertyId: P1, name: "Existing Deluxe", basePrice: 9000 } });
      await tx.roomType.create({ data: { tenantId: tenantA.tenantId, propertyId: P1, name: "Twin", basePrice: 5000 } });
      await tx.roomType.create({ data: { tenantId: tenantA.tenantId, propertyId: P1, name: "Twin", basePrice: 5500, category: "SUPERIOR" } });
      await tx.room.create({ data: { tenantId: tenantA.tenantId, propertyId: P1, roomTypeId: existingDeluxe.id, label: "900" } });
      await tx.roomType.create({ data: { tenantId: tenantA.tenantId, propertyId: P2, name: "P2 Only", basePrice: 7000 } });
    });
    await withTenant(tenantB.tenantId, (tx) =>
      tx.roomType.create({ data: { tenantId: tenantB.tenantId, propertyId: tenantB.propertyIds[0], name: "Tenant B Suite", basePrice: 20000 } }),
    );

    ownerA = await login(tenantA.tenantId, "OWNER");
    gmP1 = await login(tenantA.tenantId, "GM", P1);
    gmP2 = await login(tenantA.tenantId, "GM", P2);
    housekeepingP1 = await login(tenantA.tenantId, "HOUSEKEEPING", P1);
    ownerB = await login(tenantB.tenantId, "OWNER");
    ownerC = await login(tenantC.tenantId, "OWNER");

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(importRoutes);
    // The real, production-gated Accommodation router — for the regression
    // checks that existing manual Room Type / Room creation is unaffected.
    app.use(gateRouter("accommodation", accommodationPropertyRoutes));
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error("[import test app] unhandled", err);
      res.status(500).json({ error: "Internal server error" });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 120_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    for (const t of [tenantA, tenantB, tenantC]) {
      if (!t) continue;
      // This suite is the first to install a Business Unit on a fixture
      // tenant; the shared destroyTestTenant doesn't (and needn't) know
      // about installations, so remove ours first (FK RESTRICT on property).
      await withTenant(t.tenantId, (tx) => tx.businessUnitInstallation.deleteMany({ where: { tenantId: t.tenantId } }));
      await destroyTestTenant(t.tenantId);
    }
  }, 120_000);

  // ------------------------------------------------------------------ validation

  describe("validation & preview (stages 3/4)", () => {
    it("same-workbook parent + existing parent resolve; preview persisted; NO operational record is written", async () => {
      const before = await operationalCounts(tenantA.tenantId);
      const res = await upload(gmP1, undefined, {
        roomTypes: [["Garden Suite", 15000, "Suite", 2, 1, "Garden view"]],
        rooms: [
          ["101", "Garden Suite", "1", "East"],
          ["102", "Existing Deluxe"],
        ],
      });
      expect(res.status).toBe(201);
      const job = (await res.json()) as JobJson;
      expect(job.status).toBe("VALIDATED");
      expect(job.propertyId).toBe(P1); // bound to the GM's own branch, not to anything in the file
      expect(row(job, "ROOM_TYPES", 2).outcome).toBe("WOULD_CREATE");
      expect(row(job, "ROOMS", 2)).toMatchObject({ outcome: "WOULD_CREATE", resolution: "New room type from Room Types row 2" });
      expect(row(job, "ROOMS", 3)).toMatchObject({ outcome: "WOULD_CREATE", resolution: "Existing room type at this property" });
      expect(row(job, "ROOM_TYPES", 2).values).toMatchObject({ name: "Garden Suite", basePrice: "15000.00", category: "SUITE" });
      expect(job).toMatchObject({ totalRows: 3, createRows: 3, duplicateRows: 0, errorRows: 0 });
      // The preview payload carries no internal database ids.
      expect(JSON.stringify(job.previewPayload)).not.toMatch(/c[a-z0-9]{24}/);

      expect(await operationalCounts(tenantA.tenantId)).toEqual(before);
    });

    it("duplicate Room Type names in the workbook are invalid, and rooms referencing them are ambiguous", async () => {
      const job = (await (
        await upload(gmP1, undefined, {
          roomTypes: [
            ["Ocean", 10000],
            ["Ocean", 11000],
          ],
          rooms: [["201", "Ocean"]],
        })
      ).json()) as JobJson;
      expect(row(job, "ROOM_TYPES", 2).outcome).toBe("INVALID");
      expect(row(job, "ROOM_TYPES", 3).outcome).toBe("INVALID");
      expect(issueCodes(job, "Room Types", 2)).toContain("DUPLICATE_IN_WORKBOOK");
      expect(row(job, "ROOMS", 2).outcome).toBe("AMBIGUOUS_REFERENCE");
    });

    it("an ambiguous existing Room Type (two at this property share the name) is never guessed", async () => {
      const job = (await (await upload(gmP1, undefined, { roomTypes: [["Twin", 6000]], rooms: [["301", "Twin"]] })).json()) as JobJson;
      expect(row(job, "ROOMS", 2).outcome).toBe("AMBIGUOUS_REFERENCE");
      const msg = job.issues.find((i) => i.sheetName === "Rooms" && i.code === "AMBIGUOUS_REFERENCE")!.message;
      expect(msg).toMatch(/2 existing room types/);
      expect(row(job, "ROOM_TYPES", 2).outcome).toBe("DUPLICATE_SKIP");
      expect(issueCodes(job, "Room Types", 2)).toContain("ALREADY_EXISTS_AMBIGUOUS");
    });

    it("a missing Room Type reference is a missing dependency, with an exact-match hint", async () => {
      const job = (await (await upload(gmP1, undefined, { rooms: [["401", "existing deluxe"], ["402", "Nowhere"]] })).json()) as JobJson;
      expect(row(job, "ROOMS", 2).outcome).toBe("MISSING_DEPENDENCY");
      expect(job.issues.find((i) => i.rowNumber === 2 && i.code === "MISSING_DEPENDENCY")!.message).toMatch(/did you mean "Existing Deluxe"/);
      expect(row(job, "ROOMS", 3).outcome).toBe("MISSING_DEPENDENCY");
    });

    it("a reference to an invalid same-workbook parent is a missing dependency", async () => {
      const job = (await (await upload(gmP1, undefined, { roomTypes: [["Broken", "abc"]], rooms: [["501", "Broken"]] })).json()) as JobJson;
      expect(row(job, "ROOM_TYPES", 2).outcome).toBe("INVALID");
      expect(row(job, "ROOMS", 2).outcome).toBe("MISSING_DEPENDENCY");
      expect(job.issues.find((i) => i.sheetName === "Rooms")!.message).toMatch(/has errors and would not be created/);
    });

    it("duplicate Room labels: within the workbook are invalid; an existing label would be skipped", async () => {
      const job = (await (
        await upload(gmP1, undefined, {
          rooms: [
            ["601", "Existing Deluxe"],
            ["601", "Existing Deluxe"],
            ["900", "Existing Deluxe"],
          ],
        })
      ).json()) as JobJson;
      expect(row(job, "ROOMS", 2).outcome).toBe("INVALID");
      expect(row(job, "ROOMS", 3).outcome).toBe("INVALID");
      expect(row(job, "ROOMS", 4).outcome).toBe("DUPLICATE_SKIP");
      expect(issueCodes(job, "Rooms", 4)).toContain("ALREADY_EXISTS");
    });

    it("an existing Room Type row is a duplicate-skip and rooms resolve to the existing record", async () => {
      const job = (await (await upload(gmP1, undefined, { roomTypes: [["Existing Deluxe", 9999]], rooms: [["701", "Existing Deluxe"]] })).json()) as JobJson;
      expect(row(job, "ROOM_TYPES", 2).outcome).toBe("DUPLICATE_SKIP");
      expect(row(job, "ROOMS", 2)).toMatchObject({ outcome: "WOULD_CREATE", resolution: "Existing room type at this property" });
    });

    it("another property's or another tenant's Room Type is never resolvable", async () => {
      const job = (await (await upload(gmP1, undefined, { rooms: [["801", "P2 Only"], ["802", "Tenant B Suite"]] })).json()) as JobJson;
      expect(row(job, "ROOMS", 2).outcome).toBe("MISSING_DEPENDENCY");
      expect(row(job, "ROOMS", 3).outcome).toBe("MISSING_DEPENDENCY");
    });

    it("a formula upload is persisted as a FAILED job with the cell named and no preview payload", async () => {
      const job = (await (await upload(gmP1, undefined, { roomTypes: [["F", { formula: "2*3", result: 6 }]] })).json()) as JobJson;
      expect(job.status).toBe("FAILED");
      expect(job.previewPayload).toBeNull();
      expect(job.issues[0]).toMatchObject({ code: "FORMULA_NOT_ALLOWED", sheetName: "Room Types" });
    });

    it("a spoofed file is a FAILED job; an oversized file is rejected with 413 before parsing", async () => {
      const spoofed = (await (await upload(gmP1, undefined, Buffer.from("not,a,workbook\n"), "rooms.xlsx")).json()) as JobJson;
      expect(spoofed.status).toBe("FAILED");
      expect(spoofed.issues[0].code).toBe("FILE_NOT_A_ZIP");

      const big = await upload(gmP1, undefined, Buffer.alloc(5 * 1024 * 1024 + 10), "big.xlsx");
      expect(big.status).toBe(413);
    });
  });

  // ------------------------------------------------------------- authorization

  describe("authorization & isolation", () => {
    let jobP1: string;

    beforeAll(async () => {
      const res = await upload(gmP1, undefined, { rooms: [["1001", "Existing Deluxe"]] });
      jobP1 = ((await res.json()) as JobJson).id;
    });

    it("template download works for an authorized user and is an .xlsx", async () => {
      const res = await call(gmP1, "GET", "/imports/templates/ACCOMMODATION");
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("spreadsheetml");
      const bytes = Buffer.from(await res.arrayBuffer());
      expect(bytes.readUInt32LE(0)).toBe(0x04034b50);
    });

    it("a user without the destination permission cannot download, upload, or see history", async () => {
      expect((await call(housekeepingP1, "GET", "/imports/templates/ACCOMMODATION")).status).toBe(403);
      const before = await withTenant(tenantA.tenantId, (tx) => tx.importJob.count());
      expect((await upload(housekeepingP1, undefined, { rooms: [["1", "x"]] })).status).toBe(403);
      expect(await withTenant(tenantA.tenantId, (tx) => tx.importJob.count())).toBe(before); // denied before any file was accepted
      expect(await (await call(housekeepingP1, "GET", "/imports/jobs")).json()).toEqual([]);
      expect((await call(housekeepingP1, "GET", `/imports/jobs/${jobP1}`)).status).toBe(404);
    });

    it("a tenant without the Business Unit installed cannot download or validate, and the catalog says why", async () => {
      expect((await call(ownerC, "GET", "/imports/templates/ACCOMMODATION")).status).toBe(403);
      expect((await upload(ownerC, undefined, { rooms: [["1", "x"]] })).status).toBe(403);
      const catalog = (await (await call(ownerC, "GET", "/imports/templates")).json()) as { workbooks: { id: string; canUse: boolean; denialReason: string }[] };
      expect(catalog.workbooks.find((w) => w.id === "ACCOMMODATION")).toMatchObject({ canUse: false, denialReason: "BUSINESS_UNIT_NOT_ACTIVE" });
      // Milestone A: only the workbooks that need no business unit
      // (Suppliers, Workforce, Inventory) remain usable for tenant C.
      expect(catalog.workbooks.filter((w) => w.canUse).map((w) => w.id).sort()).toEqual(["INVENTORY", "SUPPLIERS", "WORKFORCE"]);
    });

    it("an unknown workbook cannot be downloaded or validated", async () => {
      expect((await call(ownerA, "GET", `/imports/templates/NOPE?propertyId=${P1}`)).status).toBe(404);
      expect((await call(ownerA, "POST", `/imports/NOPE/validate?propertyId=${P1}`, form(Buffer.from("x")))).status).toBe(404);
      expect((await call(ownerA, "GET", `/imports/templates/MASTER?propertyId=${P1}`)).status).toBe(404);
    });

    it("a restricted user cannot forge another branch's property context", async () => {
      expect((await call(gmP1, "GET", `/imports/templates/ACCOMMODATION?propertyId=${P2}`)).status).toBe(403);
      expect((await upload(gmP1, P2, { rooms: [["1", "x"]] })).status).toBe(403);
    });

    it("a foreign tenant's property id is rejected as not found", async () => {
      expect((await call(ownerA, "GET", `/imports/templates/ACCOMMODATION?propertyId=${tenantB.propertyIds[0]}`)).status).toBe(404);
    });

    it("an unrestricted Owner with 2+ properties must select one (missing property is never 'all')", async () => {
      const res = await call(ownerA, "GET", "/imports/templates/ACCOMMODATION");
      expect(res.status).toBe(400);
    });

    it("cross-property: another branch's user cannot open the preview or see it in history", async () => {
      expect((await call(gmP2, "GET", `/imports/jobs/${jobP1}`)).status).toBe(404);
      expect((await call(gmP2, "GET", `/imports/jobs/${jobP1}/issues`)).status).toBe(404);
      const history = (await (await call(gmP2, "GET", "/imports/jobs")).json()) as { id: string }[];
      expect(history.map((j) => j.id)).not.toContain(jobP1);
      // The owning branch and an unrestricted Owner both can.
      expect((await call(gmP1, "GET", `/imports/jobs/${jobP1}`)).status).toBe(200);
      expect((await call(ownerA, "GET", `/imports/jobs/${jobP1}`)).status).toBe(200);
      const ownerHistory = (await (await call(ownerA, "GET", "/imports/jobs")).json()) as { id: string }[];
      expect(ownerHistory.map((j) => j.id)).toContain(jobP1);
    });

    it("cross-tenant: another organization's Owner cannot open or list the preview", async () => {
      expect((await call(ownerB, "GET", `/imports/jobs/${jobP1}`)).status).toBe(404);
      expect((await call(ownerB, "GET", `/imports/jobs/${jobP1}/issues.csv`)).status).toBe(404);
      const history = (await (await call(ownerB, "GET", "/imports/jobs")).json()) as { id: string }[];
      expect(history.map((j) => j.id)).not.toContain(jobP1);
    });

    it("RLS: import_jobs/import_issues are invisible across tenants and cannot be written for another tenant", async () => {
      const seenByB = await withTenant(tenantB.tenantId, (tx) => tx.importJob.findMany({ where: { id: jobP1 } }));
      expect(seenByB).toEqual([]);
      const issuesSeenByB = await withTenant(tenantB.tenantId, (tx) => tx.importIssue.count({ where: { importJobId: jobP1 } }));
      expect(issuesSeenByB).toBe(0);
      // No tenant context at all (plain app_user connection) sees nothing.
      expect(await prisma.importJob.count({ where: { id: jobP1 } })).toBe(0);
      // Writing a row labelled with tenant A while operating as tenant B is refused by the policy.
      await expect(
        withTenant(tenantB.tenantId, (tx) =>
          tx.importJob.create({
            data: {
              tenantId: tenantA.tenantId,
              workbookType: "ACCOMMODATION",
              templateVersion: "x",
              initiatedByUserId: "x",
              status: "FAILED",
              fileName: "x",
              fileSizeBytes: 1,
              fileHash: "x",
              expiresAt: new Date(),
            },
          }),
        ),
      ).rejects.toThrow();
    });

    it("access is re-checked on every request: suspending the BU at the job's property hides its preview", async () => {
      await setStatus(tenantA.tenantId, "accommodation", "SUSPENDED", P1);
      try {
        expect((await call(gmP1, "GET", `/imports/jobs/${jobP1}`)).status).toBe(404);
        expect((await call(gmP1, "GET", "/imports/templates/ACCOMMODATION")).status).toBe(403);
      } finally {
        await setStatus(tenantA.tenantId, "accommodation", "ACTIVE", P1);
      }
      expect((await call(gmP1, "GET", `/imports/jobs/${jobP1}`)).status).toBe(200);
    });

    it("the issues CSV is downloadable by an authorized user", async () => {
      const res = await call(gmP1, "GET", `/imports/jobs/${jobP1}/issues.csv`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/csv");
    });
  });

  // ---------------------------------------------------------- persistence rules

  describe("preview retention", () => {
    it("an expired preview is lazily purged on the next read", async () => {
      const job = (await (await upload(gmP1, undefined, { rooms: [["1101", "Existing Deluxe"]] })).json()) as JobJson;
      expect(job.previewPayload).not.toBeNull();
      await withTenant(tenantA.tenantId, (tx) => tx.importJob.update({ where: { id: job.id }, data: { expiresAt: new Date(Date.now() - 1000) } }));
      const after = (await (await call(gmP1, "GET", `/imports/jobs/${job.id}`)).json()) as JobJson;
      expect(after.status).toBe("EXPIRED");
      expect(after.previewPayload).toBeNull();
    });

    it("re-uploading the same bytes creates a new independent job with an advisory warning", async () => {
      const buffer = await filledAccommodation({ rooms: [["1201", "Existing Deluxe"]] });
      const first = (await (await upload(gmP1, undefined, buffer)).json()) as JobJson;
      const second = (await (await upload(gmP1, undefined, buffer)).json()) as JobJson;
      expect(second.id).not.toBe(first.id);
      expect(second.issues.map((i) => i.code)).toContain("SAME_FILE_UPLOADED_BEFORE");
    });

    it("deleting a property (no history) cascades its preview jobs, under RLS", async () => {
      const extra = await withTenant(tenantA.tenantId, (tx) =>
        tx.property.create({ data: { tenantId: tenantA.tenantId, name: `extra-${Date.now()}`, email: `extra-${Date.now()}@example.test` } }),
      );
      await installUnit(tenantA.tenantId, "accommodation", "ACTIVE", undefined, extra.id);
      const job = (await (await upload(ownerA, extra.id, { rooms: [["1", "x"]] })).json()) as JobJson;
      expect(job.propertyId).toBe(extra.id);
      await deleteProperty(tenantA.tenantId, extra.id);
      expect(await withTenant(tenantA.tenantId, (tx) => tx.importJob.count({ where: { id: job.id } }))).toBe(0);
      expect(await withTenant(tenantA.tenantId, (tx) => tx.importIssue.count({ where: { importJobId: job.id } }))).toBe(0);
    });
  });

  // -------------------------------------------------------------- regression

  describe("regression — existing manual Room Type / Room creation is unaffected", () => {
    it("POST /room-types and POST /rooms still work through the production-gated router", async () => {
      const rt = await call(gmP1, "POST", "/room-types", { propertyId: P1, name: "Manual Type", basePrice: 4321 });
      expect(rt.status).toBe(201);
      const created = (await rt.json()) as { id: string; propertyId: string };
      expect(created.propertyId).toBe(P1);
      const room = await call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: created.id, label: "M-1" });
      expect(room.status).toBe(201);
      const dup = await call(gmP1, "POST", "/rooms", { propertyId: P1, roomTypeId: created.id, label: "M-1" });
      expect(dup.status).toBe(409);
    });
  });
});
