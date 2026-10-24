import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { accountInitial } from "../../src/lib/account-initial";

// Responsive fixes found by the live audit (content cut off on phones). Source-contract tests;
// the behaviour itself is measured in the browser at 320/375/414/768/1024 px.

const src = (rel: string) => readFileSync(join(import.meta.dir, "../../src", rel), "utf8");

describe("header avatar initial", () => {
  test("is the signed-in account, not the page's role label", () => {
    expect(accountInitial("Owner · africa@example.com")).toBe("A");
    expect(accountInitial("Management · africa@example.com")).toBe("A");
    expect(accountInitial("Branch operations · africa@example.com")).toBe("A");
    expect(accountInitial("Accommodation · gm@example.com")).toBe("G");
  });
  test("falls back to the whole label, then to A", () => {
    expect(accountInitial("Ownership")).toBe("O");
    expect(accountInitial("")).toBe("A");
  });
});

describe("rows that used to run past the screen now wrap", () => {
  test("Accommodation Reports filters wrap and the controls share the row", () => {
    const s = src("routes/dashboard.accommodation.reports.tsx");
    expect(s).toContain("flex w-full flex-wrap items-end gap-3 sm:w-auto");
    expect(s).not.toContain('<div className="flex items-end gap-3">');
  });
  test("supplier / purchase-order toolbar wraps", () => {
    expect(src("components/ops/BusinessUnitSuppliersPanel.tsx")).toContain('<div className="flex flex-wrap items-center gap-3">');
  });
  test("guest-site link block can shrink inside its card and shows the full URL on phones", () => {
    const s = src("components/website-builder/DomainModule.tsx");
    expect(s).toContain("grid-cols-[minmax(0,1fr)]");
    expect(s).toContain("break-all");
    expect(s).not.toContain("truncate"); // the full URL is shown (wrapped), never ellipsised
  });
  test("Panel may shrink inside grid/flex parents", () => {
    expect(src("components/ops/OpsShell.tsx")).toMatch(/<section className="min-w-0 max-w-full overflow-hidden/);
  });
  test("table scroll wrappers contain their own absolutely-positioned (sr-only) parts", () => {
    // An sr-only cell at the far right of a wide table escapes an unpositioned scroll wrapper and widens the whole page.
    expect(src("routes/dashboard.owner.staff.tsx")).toContain('<div className="relative overflow-x-auto">');
    expect(src("routes/dashboard.owner.staff.tsx")).not.toContain('<div className="overflow-x-auto">');
  });
  test("staff filters: wider cells at lg, dropdowns fill their cell (no fixed minimum that overflows the card)", () => {
    const s = src("routes/dashboard.owner.staff.tsx");
    expect(s).toContain("lg:grid-cols-3 xl:grid-cols-5");
    expect(s).toContain('<SelectTrigger aria-label={label} className="w-full">');
    expect(s).not.toContain("min-w-[10.5rem]");
  });
});

describe("text that was cut with an ellipsis", () => {
  test("sidebar account label wraps and keeps the full text as a tooltip", () => {
    const s = src("components/ops/OpsShell.tsx");
    expect(s).toContain("break-all");
    expect(s).toContain("title={role}");
  });
  test("header search uses a short placeholder on phones", () => {
    const s = src("components/ops/HeaderSearch.tsx");
    expect(s).toContain('isMobile ? "Search…"');
  });
});
