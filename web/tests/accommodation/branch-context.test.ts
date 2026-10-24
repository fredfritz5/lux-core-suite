import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// UX-1 — one authoritative branch context. Source-contract tests: the
// behaviour itself is verified in the browser (see the implementation report).

const src = (rel: string) => readFileSync(join(import.meta.dir, "../../src", rel), "utf8");

describe("Owner layout no longer fights an explicit branch choice", () => {
  const layout = src("routes/dashboard.owner.tsx");

  test("resets to portfolio scope once, on arrival only", () => {
    expect(layout).toContain("const [settled, setSettled] = useState(false)");
    expect(layout).toContain("if (!settled)");
    expect(layout).toContain("setSelectedPropertyId(ALL_PROPERTIES)");
    expect(layout).toContain("setSettled(true)");
  });

  test("a later selection of a real branch opens that branch's workspace", () => {
    expect(layout).toContain("landingForBranch(selectedPropertyId)");
    expect(layout).toContain("navigate({ to })");
  });

  test("still holds portfolio pages until the arrival reset has happened (no stale x-property-id queries)", () => {
    expect(layout).toMatch(/portfolio && !settled && selectedPropertyId !== undefined && selectedPropertyId !== ALL_PROPERTIES\) return null/);
  });
});

describe("Branch switcher is available on every viewport and quiet for one property", () => {
  const shell = src("components/ops/OpsShell.tsx");
  const switcher = src("components/ops/PropertySwitcher.tsx");

  test("the shell renders a phone-width branch bar (the desktop one is hidden below sm)", () => {
    expect(shell).toContain('hidden flex-1 justify-end sm:flex');
    expect(shell).toMatch(/propertySwitcher && \(\s*<div className="[^"]*sm:hidden[^"]*">\s*<PropertySwitcher \/>/);
    expect(shell).toContain("empty:hidden");
  });

  test("a single-property Owner sees a name chip and a Portfolio link, not a one-item dropdown", () => {
    expect(switcher).toContain("isOwner && properties.length === 1");
    expect(switcher).toContain("properties[0].name");
  });

  test("the single-property Portfolio link leaves selection to the Owner layout (no fight with auto-select)", () => {
    const chip = switcher.slice(switcher.indexOf("isOwner && properties.length === 1"), switcher.indexOf("const changeProperty"));
    expect(chip).not.toContain("setSelectedPropertyId(ALL_PROPERTIES)");
  });

  test("non-owners with one branch see a read-only property name, never a switcher (UX-4)", () => {
    const chip = switcher.slice(switcher.indexOf("if (!isOwner && properties.length === 1)"), switcher.indexOf("if (!isOwner && properties.length === 0)"));
    expect(chip).toContain("{properties[0].name}");
    expect(chip).not.toContain("onClick");
    expect(chip).not.toContain("<Link");
    expect(switcher).toContain("if (!isOwner && properties.length === 0) return null;");
  });
});

describe("Single-property businesses go straight to their workspace", () => {
  test("login routes a one-property Owner into that property's landing", () => {
    const routing = src("lib/post-auth-routing.ts");
    expect(routing).toContain("properties.length === 1");
    expect(routing).toContain("landingForBranch(properties[0].id, catalog)");
  });

  test("a branch page opened in portfolio view auto-selects the only property", () => {
    const gate = src("components/ops/RouteAccessGate.tsx");
    expect(gate).toContain('access.reason === "select-branch"');
    expect(gate).toContain("property.properties.length === 1");
    expect(gate).toContain("setSelectedPropertyId(onlyProperty.id)");
    // Only branch-scoped routes: organization pages keep their context.
    expect(gate).toContain("access.rule.businessUnits?.length");
    expect(gate).toContain("BRANCH_MANAGEMENT_PATHS");
  });

  test("selection never grants scope: only the client selection changes, the server still scopes the request", () => {
    const provider = src("hooks/use-property-context.tsx");
    // A restricted user's stored "ALL" is still coerced to their own branch.
    expect(provider).toContain("!canUsePortfolioScope && id === ALL_PROPERTIES");
  });
});
