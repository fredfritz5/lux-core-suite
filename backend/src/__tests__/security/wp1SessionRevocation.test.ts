import { describe, it, expect, beforeAll, afterAll } from "vitest";
import jwt from "jsonwebtoken";
import type { Request, Response } from "express";
import { env } from "../../config/env.js";
import {
  authenticate,
  validateSession,
  revokeSession,
  InvalidCredentialsError,
  TenantSuspendedError,
} from "../../modules/auth/authService.js";
import { requireAuth, SESSION_COOKIE_NAME } from "../../modules/auth/authMiddleware.js";
import { updateStaffStatus } from "../../modules/staff/staffService.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { createTestTenant, createTestUser, createTestStaff, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-1 (session/token revocation) — real-database tests, same discipline
// as the Phase 1.1 security suite: no mocked Prisma client, real RLS,
// real tenants, cleaned up afterward. authService.ts's functions are
// exactly what requireAuth/authRoutes.ts call in production, so testing
// them directly here is testing the real enforcement path, not a
// simulation of it.
const PASSWORD = "password123"; // matches testTenant.ts's createTestUser hash

// Staff has FORCE ROW LEVEL SECURITY — going through the raw `prisma`
// client here (no tenant context set) wouldn't error, it would silently
// match zero rows, which is exactly the kind of false-negative this
// whole test suite exists to catch elsewhere. withTenant, same as every
// other write in this fixture.
async function setEmploymentStatus(tenantId: string, userId: string, status: "ACTIVE" | "ON_LEAVE" | "TERMINATED") {
  await withTenant(tenantId, (tx) => tx.staff.updateMany({ where: { userId }, data: { employmentStatus: status } }));
}

describe("WP-1 — session/token revocation", () => {
  let tenant: TestTenant;

  beforeAll(async () => {
    tenant = await createTestTenant(1);
  });

  afterAll(async () => {
    await destroyTestTenant(tenant.tenantId);
  });

  describe("login-time employment enforcement", () => {
    it("Case 1 — active staff can log in", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const result = await authenticate(user.email, PASSWORD);
      expect(result.sessionId).toBeDefined();
    });

    it("Case 3 — terminated staff cannot log in", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      await setEmploymentStatus(tenant.tenantId, userId, "TERMINATED");
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      await expect(authenticate(user.email, PASSWORD)).rejects.toBeInstanceOf(InvalidCredentialsError);
    });

    it("Case 4 — ON_LEAVE staff can still log in (deliberate: a temporary absence is not a revocation)", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      await setEmploymentStatus(tenant.tenantId, userId, "ON_LEAVE");
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const result = await authenticate(user.email, PASSWORD);
      expect(result.sessionId).toBeDefined();
    });

    it("correct password does not override TERMINATED status", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      await setEmploymentStatus(tenant.tenantId, userId, "TERMINATED");
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      // Same password that worked before termination.
      await expect(authenticate(user.email, PASSWORD)).rejects.toBeInstanceOf(InvalidCredentialsError);
    });

    it("Case 11 — tenant suspension still blocks login", async () => {
      const suspended = await createTestTenant(0);
      const userId = await createTestUser(suspended.tenantId, "OWNER");
      await prisma.tenant.update({ where: { id: suspended.tenantId }, data: { suspendedAt: new Date() } });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      await expect(authenticate(user.email, PASSWORD)).rejects.toBeInstanceOf(TenantSuspendedError);
      await destroyTestTenant(suspended.tenantId);
    });

    it("Case 12 — Owner (no employment-check regression) can still log in", async () => {
      const userId = await createTestUser(tenant.tenantId, "OWNER");
      await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: null });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const result = await authenticate(user.email, PASSWORD);
      expect(result.sessionId).toBeDefined();
    });

    it("Case 13/16 — a User with no linked Staff record (e.g. AI_SERVICE) can still log in — absence of Staff is not denial", async () => {
      const userId = await createTestUser(tenant.tenantId, "AI_SERVICE");
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const result = await authenticate(user.email, PASSWORD);
      expect(result.sessionId).toBeDefined();
    });

    it("wrong password is still rejected (unrelated to this change, regression check)", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      await expect(authenticate(user.email, "wrong-password")).rejects.toBeInstanceOf(InvalidCredentialsError);
    });
  });

  describe("request-time session validity", () => {
    it("Case 2 — an active session validates successfully", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const { sessionId } = await authenticate(user.email, PASSWORD);
      expect(await validateSession(tenant.tenantId, sessionId, userId)).toBe(true);
    });

    it("Case 5/13(adversarial) — existing session becomes invalid immediately after termination", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      const staffId = await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const { sessionId } = await authenticate(user.email, PASSWORD);
      expect(await validateSession(tenant.tenantId, sessionId, userId)).toBe(true);

      await updateStaffStatus(tenant.tenantId, staffId, "TERMINATED", tenant.propertyIds[0]);

      expect(await validateSession(tenant.tenantId, sessionId, userId)).toBe(false);
    });

    it("Case 20 — terminating a staff member revokes ALL of their active sessions, not just one", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      const staffId = await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const sessionA = await authenticate(user.email, PASSWORD);
      const sessionB = await authenticate(user.email, PASSWORD);
      expect(sessionA.sessionId).not.toBe(sessionB.sessionId);

      await updateStaffStatus(tenant.tenantId, staffId, "TERMINATED", tenant.propertyIds[0]);

      expect(await validateSession(tenant.tenantId, sessionA.sessionId, userId)).toBe(false);
      expect(await validateSession(tenant.tenantId, sessionB.sessionId, userId)).toBe(false);
    });

    it("Case 19 — terminating User A does not revoke User B's session", async () => {
      const userIdA = await createTestUser(tenant.tenantId, "FRONT_DESK");
      const staffIdA = await createTestStaff(tenant.tenantId, { userId: userIdA, primaryPropertyId: tenant.propertyIds[0] });
      const userIdB = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId: userIdB, primaryPropertyId: tenant.propertyIds[0] });
      const userA = await prisma.user.findUniqueOrThrow({ where: { id: userIdA } });
      const userB = await prisma.user.findUniqueOrThrow({ where: { id: userIdB } });
      const sessionA = await authenticate(userA.email, PASSWORD);
      const sessionB = await authenticate(userB.email, PASSWORD);

      await updateStaffStatus(tenant.tenantId, staffIdA, "TERMINATED", tenant.propertyIds[0]);

      expect(await validateSession(tenant.tenantId, sessionA.sessionId, userIdA)).toBe(false);
      expect(await validateSession(tenant.tenantId, sessionB.sessionId, userIdB)).toBe(true);
    });

    it("Case 6/7 — reactivation does not resurrect the old session, but a fresh login works", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      const staffId = await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const oldSession = await authenticate(user.email, PASSWORD);

      await updateStaffStatus(tenant.tenantId, staffId, "TERMINATED", tenant.propertyIds[0]);
      await updateStaffStatus(tenant.tenantId, staffId, "ACTIVE", tenant.propertyIds[0]);

      // Old session must stay dead even after reactivation.
      expect(await validateSession(tenant.tenantId, oldSession.sessionId, userId)).toBe(false);

      // A fresh login must succeed and produce a genuinely new, valid session.
      const newSession = await authenticate(user.email, PASSWORD);
      expect(newSession.sessionId).not.toBe(oldSession.sessionId);
      expect(await validateSession(tenant.tenantId, newSession.sessionId, userId)).toBe(true);
    });

    it("Case 8/9 — logout revokes the session and it cannot be reused", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const { sessionId } = await authenticate(user.email, PASSWORD);

      await revokeSession(tenant.tenantId, sessionId, "logout");

      expect(await validateSession(tenant.tenantId, sessionId, userId)).toBe(false);
      // Double logout / re-revoke must not throw (idempotent).
      await expect(revokeSession(tenant.tenantId, sessionId, "logout")).resolves.not.toThrow();
    });

    it("adversarial — a tampered/nonexistent session id is rejected", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      expect(await validateSession(tenant.tenantId, "nonexistent-session-id", userId)).toBe(false);
    });

    it("adversarial — a session cannot be used by a user id it doesn't belong to", async () => {
      const userIdA = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId: userIdA, primaryPropertyId: tenant.propertyIds[0] });
      const userIdB = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId: userIdB, primaryPropertyId: tenant.propertyIds[0] });
      const userA = await prisma.user.findUniqueOrThrow({ where: { id: userIdA } });
      const { sessionId } = await authenticate(userA.email, PASSWORD);

      expect(await validateSession(tenant.tenantId, sessionId, userIdB)).toBe(false);
    });

    it("Case 17 (adversarial) — a session cannot be validated under a different tenant", async () => {
      const otherTenant = await createTestTenant(0);
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const { sessionId } = await authenticate(user.email, PASSWORD);

      expect(await validateSession(otherTenant.tenantId, sessionId, userId)).toBe(false);
      // The genuine tenant must still work — proves the false above is real isolation, not a broken check.
      expect(await validateSession(tenant.tenantId, sessionId, userId)).toBe(true);

      await destroyTestTenant(otherTenant.tenantId);
    }, 15_000); // a full tenant create/destroy (role+permission seeding) inside the test body — same fixture budget as WP-3's comparable cross-tenant test
  });

  describe("requireAuth middleware — legacy-token compatibility and malformed tokens", () => {
    function fakeReqRes(cookieValue: string | undefined) {
      const req = { cookies: cookieValue ? { [SESSION_COOKIE_NAME]: cookieValue } : {}, headers: {} } as unknown as Request;
      const status: { code?: number; body?: unknown } = {};
      const res = {
        status(code: number) {
          status.code = code;
          return this;
        },
        json(body: unknown) {
          status.body = body;
          return this;
        },
      } as unknown as Response;
      return { req, res, status };
    }

    it("Case 10 — a malformed token is rejected", async () => {
      const { req, res, status } = fakeReqRes("not-a-real-jwt");
      let nextCalled = false;
      requireAuth(req, res, () => {
        nextCalled = true;
      });
      expect(nextCalled).toBe(false);
      expect(status.code).toBe(401);
    });

    it("Case 10 — a token signed with the wrong secret is rejected", async () => {
      const forged = jwt.sign({ sub: "x", tenantId: tenant.tenantId, role: "OWNER", sid: "whatever" }, "wrong-secret");
      const { req, res, status } = fakeReqRes(forged);
      let nextCalled = false;
      requireAuth(req, res, () => {
        nextCalled = true;
      });
      expect(nextCalled).toBe(false);
      expect(status.code).toBe(401);
    });

    it("adversarial — a legacy token with no `sid` claim is rejected outright, not silently trusted", async () => {
      const legacyToken = jwt.sign({ sub: "some-user-id", tenantId: tenant.tenantId, role: "OWNER" }, env.jwtSecret, { expiresIn: "8h" });
      const { req, res, status } = fakeReqRes(legacyToken);
      let nextCalled = false;
      requireAuth(req, res, () => {
        nextCalled = true;
      });
      expect(nextCalled).toBe(false);
      expect(status.code).toBe(401);
    });

    it("missing token entirely is rejected", async () => {
      const { req, res, status } = fakeReqRes(undefined);
      let nextCalled = false;
      requireAuth(req, res, () => {
        nextCalled = true;
      });
      expect(nextCalled).toBe(false);
      expect(status.code).toBe(401);
    });
  });
});
