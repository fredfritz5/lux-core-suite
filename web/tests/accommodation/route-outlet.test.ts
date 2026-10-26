import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// UX-0 — every /dashboard/accommodation/* child route must be able to mount.
// A child route only renders where its parent renders an <Outlet />. The
// parent used to render the Accommodation Overview itself, so all of the
// children showed the Overview under their own page title (live audit C1).

const routesDir = join(import.meta.dir, "../../src/routes");
const read = (name: string) => readFileSync(join(routesDir, name), "utf8");
const tree = readFileSync(join(import.meta.dir, "../../src/routeTree.gen.ts"), "utf8");

const LAYOUT = "dashboard.accommodation.tsx";
const INDEX = "dashboard.accommodation.index.tsx";
const children = readdirSync(routesDir).filter(
  (f) => /^dashboard\.accommodation\..+\.tsx$/.test(f) && f !== LAYOUT,
);

// routeTree.gen.ts names a route by capitalising each dash/dot-separated part.
const treeName = (file: string) =>
  "DashboardAccommodation" +
  file
    .replace(/^dashboard\.accommodation\./, "")
    .replace(/\.tsx$/, "")
    .split(/[-.]/)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join("") +
  "Route";

describe("Accommodation layout route renders child routes", () => {
  test("the layout is a bare Outlet and does not render the Overview itself", () => {
    const src = read(LAYOUT);
    expect(src).toContain("Outlet");
    expect(src).not.toContain("AccommodationWorkspace");
  });

  test("the Overview lives on the index route only", () => {
    const src = read(INDEX);
    expect(src).toContain('createFileRoute("/dashboard/accommodation/")');
    expect(src).toContain("AccommodationWorkspace");
    expect(src).toContain("Accommodation Overview");
  });

  test("the audited child routes all exist as files", () => {
    for (const name of [
      "units", "unit-types", "rates", "staff", "finance", "reports", "inventory",
    ]) {
      expect(children).toContain(`dashboard.accommodation.${name}.tsx`);
    }
  });

  test("every child route is registered under the layout in the generated route tree", () => {
    const start = tree.indexOf("interface DashboardAccommodationRouteChildren");
    expect(start).toBeGreaterThan(-1);
    const block = tree.slice(start, tree.indexOf("}", start));
    for (const file of children) expect(block).toContain(treeName(file));
    expect(block).toContain("DashboardAccommodationIndexRoute");
  });

  test("no child route renders the Overview component in place of its own screen", () => {
    for (const file of children) {
      if (file === INDEX) continue;
      const src = read(file);
      // Model workspaces intentionally reuse AccommodationWorkspace WITH a model prop;
      // a bare <AccommodationWorkspace /> would be the Overview in disguise.
      expect(src).not.toMatch(/<AccommodationWorkspace\s*\/>/);
    }
  });

  test("each child declares its own canonical path under the layout", () => {
    for (const file of children) {
      if (file === INDEX) continue;
      const slug = file.replace(/^dashboard\.accommodation\./, "").replace(/\.tsx$/, "");
      expect(read(file)).toContain(`createFileRoute("/dashboard/accommodation/${slug}")`);
    }
  });
});

describe("Closed model pages explain themselves instead of redirecting", () => {
  test("the access gate no longer navigates a model-disabled route to the Overview", () => {
    const gate = readFileSync(join(import.meta.dir, "../../src/components/ops/RouteAccessGate.tsx"), "utf8");
    expect(gate).not.toContain('navigate({ to: "/dashboard/accommodation" })');
    expect(gate).not.toContain("modelDisabled");
  });

  test("the retired model, eligibility, building and setup pages no longer exist as files (AC-S2)", () => {
    for (const name of ["buildings", "eligibility", "hotel", "short-stay", "serviced-apartment", "extended-stay", "residential", "setup"]) {
      expect(children).not.toContain(`dashboard.accommodation.${name}.tsx`);
    }
  });

  test("the access-denied screen has no operating-model explanation any more", () => {
    const denied = readFileSync(join(import.meta.dir, "../../src/components/ops/AccessDenied.tsx"), "utf8");
    expect(denied).not.toContain("is not switched on at this branch");
    expect(denied).not.toContain("MODEL_LABEL");
    expect(denied).not.toContain("operating-model");
  });
});
