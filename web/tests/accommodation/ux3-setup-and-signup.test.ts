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
  test("sends the owner straight to the guided setup after registering for Accommodation", () => {
    expect(portal).toContain('navigate({ to: runsAccommodation ? "/dashboard/setup" : await routeAfterAuth() })');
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

describe("the setup guide is Owner-only and per property", () => {
  test("Owner can open it; a General Manager cannot", () => {
    const withUnits = context(["accommodation"]);
    expect(evaluateRouteAccess("/dashboard/setup", owner(), withUnits).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/setup", systemRole("GM"), withUnits)).toMatchObject({ state: "denied", reason: "permission" });
    expect(evaluateRouteAccess("/dashboard/setup", systemRole("FRONT_DESK"), withUnits).state).toBe("denied");
  });
  test("a business without Accommodation has nothing to set up", () => {
    expect(evaluateRouteAccess("/dashboard/setup", owner(), context(["spa"])).state).toBe("denied");
  });
  test("in portfolio view it asks for a property (or auto-selects the only one)", () => {
    expect(evaluateRouteAccess("/dashboard/setup", owner(), context([], { propertySelected: false, canSelectBranch: true }))).toMatchObject({ state: "denied", reason: "select-branch" });
  });
});

describe("the guide page and navigation", () => {
  const page = src("routes/dashboard.setup.tsx");
  test("reads progress from the server and stores none of its own", () => {
    expect(page).toContain("getGuidedSetup(filterPropertyId!)");
    expect(page).not.toMatch(/localStorage|sessionStorage/);
  });
  test("single-property owners get the simple picker without organization-default wording", () => {
    expect(page).toContain("simple={singleProperty}");
    const sheet = src("components/accommodation/OperatingModelsSheet.tsx");
    expect(sheet).toContain("simple = false");
    expect(sheet).toContain("canSetOrgDefault && !simple");
    expect(sheet).toContain("!simple && (");
  });
  test("a single-property Owner can confirm the starting default, and the guide refreshes after saving", () => {
    const sheet = src("components/accommodation/OperatingModelsSheet.tsx");
    expect(sheet).toContain('simple && scope === "PROPERTY" && config.effective.source === "LEGACY_DEFAULT"');
    expect(sheet).toContain("!canSave || selected.length === 0");
    expect(sheet).toContain("accommodationKeys.guidedSetup(propertyId)");
    expect(sheet).toContain('simple ? "What kind of accommodation do you run?"');
  });
  test("the guide uses plain words, not branch, override or enum wording", () => {
    const visible = page.replace(/\/\/.*$/gm, "");
    for (const jargon of ["override", "organization default", "eligib", "enum"]) expect(visible.toLowerCase()).not.toContain(jargon);
  });
  test("guided steps link to the existing screens instead of rebuilding them", () => {
    const backend = readFileSync(join(import.meta.dir, "../../../backend/src/modules/accommodation/guidedSetup.ts"), "utf8");
    for (const path of ["/dashboard/accommodation/units", "/dashboard/accommodation/unit-types", "/dashboard/accommodation/rates", "/dashboard/owner/staff", "/dashboard/manage"]) expect(backend).toContain(path);
  });
  test("the resume banner is on the Owner home and the Management overview and shows nothing once complete", () => {
    expect(src("routes/dashboard.owner.index.tsx")).toContain("<SetupBanner />");
    expect(src("routes/dashboard.manage.tsx")).toContain("<SetupBanner />");
    expect(src("components/accommodation/SetupBanner.tsx")).toContain("setup.data.complete");
  });
  test("Setup guide is in the menu, in the portfolio view as well as inside a property", () => {
    const nav = src("lib/role-nav.tsx");
    expect(nav).toContain('to: "/dashboard/setup"');
    expect(nav).toContain('"/dashboard/setup",');
  });
});
