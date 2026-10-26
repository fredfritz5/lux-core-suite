import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { orderBusinessUnits, recommendPlan, validateSignupStep, type SignupValues } from "../../src/lib/signup";
import { evaluateRouteAccess } from "../../src/lib/capabilities/route-registry";
import { context, owner, systemRole } from "../capabilities/fixtures";

// UX-3 — simplified registration and the guided setup.

const src = (rel: string) => readFileSync(join(import.meta.dir, "../../src", rel), "utf8");
const v = (over: Partial<SignupValues> = {}): SignupValues => ({
  selectedUnitIds: ["accommodation"], orgName: "Baraka", email: "owner@baraka.example", password: "longenough", confirmPassword: "longenough",
  propertyName: "Baraka Suites", address: "", phone: "", ...over,
});

describe("registration validation (plain-language, one message at a time)", () => {
  test("step 1 needs at least one service", () => {
    expect(validateSignupStep("units", v({ selectedUnitIds: [] }))).toBe("Choose at least one service you run.");
    expect(validateSignupStep("units", v())).toBeNull();
  });
  test("step 2 checks name, email, password length and match, in that order", () => {
    expect(validateSignupStep("account", v({ orgName: "  " }))).toBe("Enter your business name.");
    expect(validateSignupStep("account", v({ email: "nope" }))).toBe("Enter a valid email address.");
    expect(validateSignupStep("account", v({ email: "a@b" }))).toBe("Enter a valid email address.");
    expect(validateSignupStep("account", v({ password: "short", confirmPassword: "short" }))).toBe("Your password needs at least 8 characters.");
    expect(validateSignupStep("account", v({ confirmPassword: "different1" }))).toBe("The two passwords don't match.");
    expect(validateSignupStep("account", v())).toBeNull();
  });
  test("step 3 needs only a property name; address and phone are optional", () => {
    expect(validateSignupStep("property", v({ propertyName: " " }))).toBe("Enter your property's name.");
    expect(validateSignupStep("property", v({ address: "", phone: "" }))).toBeNull();
  });
});

describe("plan and ordering", () => {
  const plans = [
    { id: "pro", displayOrder: 3, maxBusinessUnits: 10, maxProperties: 5 },
    { id: "single", displayOrder: 1, maxBusinessUnits: 1, maxProperties: 1 },
    { id: "starter", displayOrder: 2, maxBusinessUnits: 3, maxProperties: 2 },
  ];
  test("picks the smallest plan that fits the number of services", () => {
    expect(recommendPlan(plans, 1)?.id).toBe("single");
    expect(recommendPlan(plans, 2)?.id).toBe("starter");
    expect(recommendPlan(plans, 7)?.id).toBe("pro");
    expect(recommendPlan(plans, 11)).toBeUndefined();
  });
  test("a plan that allows no property is never chosen; unlimited counts as fitting", () => {
    expect(recommendPlan([{ id: "none", displayOrder: 1, maxBusinessUnits: null, maxProperties: 0 }, { id: "ok", displayOrder: 2, maxBusinessUnits: null, maxProperties: null }], 5)?.id).toBe("ok");
  });
  test("Accommodation is listed first", () => {
    expect(orderBusinessUnits([{ id: "spa" }, { id: "restaurant" }, { id: "accommodation" }]).map((u) => u.id)).toEqual(["accommodation", "spa", "restaurant"]);
  });
});

describe("the registration page", () => {
  const portal = src("routes/portal.tsx");
  test("has three steps, and the property contact email defaults to the owner's", () => {
    expect(portal).toContain('const STEPS = ["units", "account", "property"] as const;');
    expect(portal).toContain("email: email.trim() }]");
    expect(portal).not.toContain("Branch email");
    expect(portal).not.toContain("Choose your plan");
  });
  test("never saves the password in the draft, and keeps the draft across tab closes", () => {
    expect(portal).toContain("window.localStorage.setItem(SIGNUP_DRAFT_KEY");
    const draftLine = portal.split("\n").find((l) => l.includes("const draft: SignupDraft ="))!;
    expect(draftLine).toBeTruthy();
    expect(draftLine.toLowerCase()).not.toContain("password");
    // The draft type itself omits both password fields.
    expect(portal).toContain('interface SignupDraft extends Omit<SignupValues, "password" | "confirmPassword">');
  });
  test("sends the owner to Help & Getting Started after registering for Accommodation", () => {
    expect(portal).toContain('navigate({ to: runsAccommodation ? "/dashboard/help" : await routeAfterAuth() })');
  });
  test("still goes through the same server signup (validation, entitlements, tenant isolation)", () => {
    expect(portal).toContain("registerTenant({");
    expect(portal).toContain("onboarding: true");
    expect(portal).toContain("planId: plan.id");
  });
  test("restores the draft after the first render, so the server-rendered page still matches", () => {
    expect(portal).not.toContain("useState(readSignupDraft)");
    expect(portal).toContain("const restored = readSignupDraft();");
    expect(portal).toContain("if (!draftLoaded) return;");
  });
  test("no developer wording about payment providers", () => {
    expect(portal).not.toContain("isn't connected yet in this environment");
  });
});

describe("the retired setup guide", () => {
  test("is gone: no route, page or banner, and the Owner home no longer shows a setup banner", () => {
    expect(evaluateRouteAccess("/dashboard/setup", owner(), context(["accommodation"])).state).not.toBe("allowed");
    expect(() => src("routes/dashboard.setup.tsx")).toThrow();
    expect(src("routes/dashboard.owner.index.tsx")).not.toContain("SetupBanner");
    expect(src("routes/dashboard.manage.tsx")).not.toContain("SetupBanner");
  });
  test("Help & Getting Started replaces it and any signed-in Accommodation user can open it", () => {
    expect(evaluateRouteAccess("/dashboard/help", systemRole("FRONT_DESK"), context(["accommodation"])).state).toBe("allowed");
    expect(src("lib/role-nav.tsx")).toContain('to: "/dashboard/help"');
  });
});
