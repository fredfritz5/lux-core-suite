import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { anyModelReady, readinessBadge } from "../../src/lib/model-readiness";
import { MODEL_OPERATIONS_AVAILABLE } from "../../src/lib/accommodation-taxonomy";
import { auditEntryTitle } from "../../src/lib/audit-label";

// UX-2 — honest model readiness. The server decides the stage; the frontend only chooses words, and must
// never describe an unfinished model as ready.

const r = (stage: "ENABLED" | "CONFIGURED" | "READY", codes: Array<"NO_UNITS" | "NO_PRICE" | "OPERATIONS_PENDING">) => ({
  stage,
  operationsAvailable: !codes.includes("OPERATIONS_PENDING"),
  blockers: codes.map((code) => ({ code, text: `text:${code}` })),
});

describe("readinessBadge wording", () => {
  test("READY is the only stage described as ready to take bookings", () => {
    expect(readinessBadge(r("READY", []))).toMatchObject({ label: "Ready to take bookings", tone: "ready" });
    for (const stage of ["ENABLED", "CONFIGURED"] as const) {
      expect(readinessBadge(r(stage, ["OPERATIONS_PENDING"])).label).not.toBe("Ready to take bookings");
    }
  });
  test("a fully set-up model whose operations are not built is 'Coming soon', not ready", () => {
    expect(readinessBadge(r("CONFIGURED", ["OPERATIONS_PENDING"]))).toMatchObject({ label: "Coming soon", tone: "pending", hint: "text:OPERATIONS_PENDING" });
  });
  test("missing units or price is 'Needs setup' and names the first thing to do", () => {
    expect(readinessBadge(r("ENABLED", ["NO_UNITS", "NO_PRICE"]))).toMatchObject({ label: "Needs setup", tone: "todo", hint: "text:NO_UNITS" });
    expect(readinessBadge(r("ENABLED", ["NO_PRICE", "OPERATIONS_PENDING"]))).toMatchObject({ label: "Needs setup", hint: "text:NO_PRICE" });
  });
  test("a branch is 'ready to take bookings' only if some model is READY", () => {
    expect(anyModelReady([{ stage: "CONFIGURED" }, { stage: "ENABLED" }])).toBe(false);
    expect(anyModelReady([{ stage: "CONFIGURED" }, { stage: "READY" }])).toBe(true);
    expect(anyModelReady([])).toBe(false);
  });
});

describe("the frontend's 'operations available' wording cannot drift from the server", () => {
  const backend = readFileSync(join(import.meta.dir, "../../../backend/src/modules/accommodation/modelReadiness.ts"), "utf8");
  test("every model matches MODEL_OPERATIONS on the server", () => {
    for (const [model, available] of Object.entries(MODEL_OPERATIONS_AVAILABLE)) {
      const m = backend.match(new RegExp(`${model}:\\s*\\{\\s*available:\\s*(true|false)`));
      expect(m, `${model} missing on the server`).not.toBeNull();
      expect(m![1] === "true", model).toBe(available);
    }
  });
});

describe("audit rows name the model they concern", () => {
  test("model activation / disabling shows which model", () => {
    expect(auditEntryTitle({ actionLabel: "Accommodation model disabled", resourceType: "accommodation_model", resourceId: "SHORT_STAY_RENTAL" })).toBe("Accommodation model disabled — Short-Stay / Holiday Rental");
    expect(auditEntryTitle({ actionLabel: "Accommodation model activated", resourceType: "accommodation_model", resourceId: "HOTEL_LODGE" })).toBe("Accommodation model activated — Hotel & Lodge");
  });
  test("other audit rows are unchanged", () => {
    expect(auditEntryTitle({ actionLabel: "Payment refunded", resourceType: "payment", resourceId: "abc" })).toBe("Payment refunded");
    expect(auditEntryTitle({ actionLabel: "Accommodation model disabled", resourceType: "accommodation_model", resourceId: null })).toBe("Accommodation model disabled");
  });
});

describe("UI wiring", () => {
  const src = (rel: string) => readFileSync(join(import.meta.dir, "../../src", rel), "utf8");
  test("the Owner page shows server readiness and no longer claims 'Not certified'", () => {
    const s = src("routes/dashboard.owner.accommodation.tsx");
    expect(s).toContain("getModelReadiness(row.property.id)");
    expect(s).toContain("<ModelReadinessList");
    expect(s).not.toContain("Not certified");
    expect(s).not.toContain("not yet implemented");
  });
  test("the branch Overview asks for readiness only when the user holds the properties capability", () => {
    expect(src("components/accommodation/AccommodationWorkspace.tsx")).toContain('canSeeReadiness = can(capabilities, "properties")');
  });
  test("the model picker marks unfinished models 'Coming soon' before they are switched on", () => {
    const s = src("components/accommodation/OperatingModelsSheet.tsx");
    expect(s).toContain("!MODEL_OPERATIONS_AVAILABLE[entry.model]");
    expect(s).toContain("Coming soon");
  });
  test("audit lists use the model-naming title", () => {
    expect(src("routes/dashboard.audit.tsx")).toContain("auditEntryTitle(entry)");
    expect(src("components/management/ManagementKit.tsx")).toContain("auditEntryTitle(entry)");
  });
});
