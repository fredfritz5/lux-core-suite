import { describe, expect, test } from "bun:test";
import { capabilityQueryKey, deriveSnapshot, shouldRecheckSession, type CapabilityQueryState } from "../../src/lib/capabilities/session";
import type { PermissionCatalogResponse } from "../../src/lib/capabilities/model";
import { LEGACY_IMPLIED_RESOURCES, RESOURCES } from "./fixtures";

function catalog(role: string, effective: string[]): PermissionCatalogResponse {
  return {
    resources: [...RESOURCES],
    legacyImplications: LEGACY_IMPLIED_RESOURCES as Record<string, string[][]>,
    me: { role, roleName: role, bypassesPermissionChecks: false, branchScope: "OWN_BRANCH", explicit: effective, effective, impliedBy: {} },
  };
}

const base: CapabilityQueryState = {
  authLoading: false,
  authErrorStatus: null,
  userId: "u1",
  authRole: "FRONT_DESK",
  catalogErrorStatus: undefined,
  catalogData: catalog("FRONT_DESK", ["reservations"]),
};

describe("session expiry and loading states", () => {
  test("ready only when auth and the catalog agree", () => {
    const s = deriveSnapshot(base);
    expect(s.status).toBe("ready");
    expect(s.effective.has("reservations")).toBe(true);
  });

  test("expired session (/auth/me 401) -> unauthenticated, no capabilities", () => {
    const s = deriveSnapshot({ ...base, authErrorStatus: 401 });
    expect(s.status).toBe("unauthenticated");
    expect(s.effective.size).toBe(0);
  });

  test("session revoked while the catalog request is in flight (catalog 401) -> unauthenticated, not a stale ready snapshot", () => {
    expect(deriveSnapshot({ ...base, catalogErrorStatus: 401 }).status).toBe("unauthenticated");
  });

  test("server/network failure -> error (fail closed)", () => {
    expect(deriveSnapshot({ ...base, catalogErrorStatus: 500 }).status).toBe("error");
    expect(deriveSnapshot({ ...base, catalogErrorStatus: null }).status).toBe("error");
    expect(deriveSnapshot({ ...base, authErrorStatus: 500 }).status).toBe("error");
  });

  test("still loading -> loading", () => {
    expect(deriveSnapshot({ ...base, authLoading: true }).status).toBe("loading");
    expect(deriveSnapshot({ ...base, catalogData: undefined }).status).toBe("loading");
    expect(deriveSnapshot({ ...base, userId: undefined }).status).toBe("loading");
  });

  test("a catalog for a different role than the signed-in account is never applied", () => {
    expect(deriveSnapshot({ ...base, authRole: "HOUSEKEEPING" }).status).toBe("error");
  });
});

describe("account switching", () => {
  test("capabilities are cached per user id", () => {
    expect(capabilityQueryKey("u1")).not.toEqual(capabilityQueryKey("u2"));
    expect(capabilityQueryKey(undefined)).toEqual(["capabilities", "anonymous"]);
    // prefix shared so a single invalidation refreshes every cached user
    expect(capabilityQueryKey("u1")[0]).toBe("capabilities");
  });
});

describe("401 on any API call re-checks the session", () => {
  test("data/mutation 401 -> re-check", () => {
    expect(shouldRecheckSession(401, ["reservations"])).toBe(true);
    expect(shouldRecheckSession(401)).toBe(true);
  });
  test("403/404/409 are authorization/business answers, not session expiry", () => {
    for (const status of [400, 403, 404, 409, 500]) expect(shouldRecheckSession(status, ["x"])).toBe(false);
  });
  test("the /auth/me query's own 401 does not re-trigger itself (no loop)", () => {
    expect(shouldRecheckSession(401, ["auth", "me"])).toBe(false);
  });
});
