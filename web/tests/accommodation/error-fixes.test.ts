import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Errors found by sweeping every page as Owner/GM on the isolated stack. Source-contract tests;
// the behaviour is confirmed in the browser (no failing requests, no dead-end pages).

const src = (rel: string) => readFileSync(join(import.meta.dir, "../../src", rel), "utf8");

describe("portfolio pages no longer call branch-only endpoints", () => {
  test("Owner home asks for rooms once per branch that runs Accommodation", () => {
    const s = src("routes/dashboard.owner.index.tsx");
    expect(s).not.toContain("listRooms()"); // a portfolio-wide GET /rooms is refused with 403
    expect(s).toContain("listRooms(p.id)");
    expect(s).toContain('unitIdsFor(index).includes("accommodation")');
  });

  test("Enter a Branch asks for rooms and room types per branch, only where Accommodation runs", () => {
    const s = src("routes/dashboard.owner.properties.tsx");
    expect(s).not.toContain("listRooms()");
    expect(s).not.toContain("listRoomTypes()");
    expect(s).toContain("listRooms(p.id)");
    expect(s).toContain("listRoomTypes(p.id)");
    expect(s).toContain("runsAccommodation(index)");
  });
});

describe("requests are only made for data the user may see", () => {
  test("the Operations Dashboard queries require the dashboard capability", () => {
    const s = src("routes/dashboard.index.tsx");
    expect(s).toContain('useRouteAccess("/dashboard").state === "allowed"');
    expect((s.match(/enabled: isReady && mayView/g) ?? []).length).toBe(3);
  });
  test("the guest-request panel only lists staff for users who hold the staff capability", () => {
    const s = src("components/ops/GuestServiceRequestsPanel.tsx");
    expect(s).toContain('enabled: can(capabilities, "staff")');
  });
});

describe("the sign-in landing sees the branch's Accommodation models", () => {
  test("the landing no longer loads branch models: nothing about a landing depends on them (AC-S2)", () => {
    const s = src("lib/post-auth-routing.ts");
    expect(s).not.toContain("getAccommodationModels");
    expect(s).not.toContain("activeAccommodationModels");
    expect(s).not.toContain("accommodationModelsError");
  });
});

describe("/dashboard no longer dead-ends roles without the reports capability", () => {
  const gate = src("components/ops/RouteAccessGate.tsx");
  test("a denied /dashboard sends the user to the landing their role does have", () => {
    expect(gate).toContain("useLandingPath");
    expect(gate).toContain('access.reason === "permission"');
    expect(gate).toContain("navigate({ to: landing, replace: true })");
  });
  test("only the dashboard home is redirected, and never to itself (no loop)", () => {
    expect(gate).toContain('pathname === "/dashboard" || pathname === "/dashboard/"');
    expect(gate).toContain('landing !== "/dashboard"');
  });
  test("the dashboard-home redirect no longer waits for branch models (AC-S2)", () => {
    expect(gate).not.toContain("modelsSettled");
    expect(gate).not.toContain("useAccessContext");
    expect(gate).toContain("isDashboardHome && access.state");
  });
  test("every other denied page still explains itself in place", () => {
    expect(gate).toContain("<AccessDenied access={access} />");
  });
});
