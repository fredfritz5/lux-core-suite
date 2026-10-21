import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateRouteAccess, findRouteRule } from "../../src/lib/capabilities/route-registry";
import { context, owner, snapshotFor, systemRole } from "../capabilities/fixtures";

const PATH = "/dashboard/accommodation/buildings";
const SRC = join(import.meta.dir, "../../src");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

describe("UI-2 buildings access", () => {
  test("is registered for property, inventory, or availability readers behind Accommodation", () => {
    expect(findRouteRule(PATH)).toMatchObject({
      requirement: { anyOf: ["properties", "accommodation.inventory.manage", "accommodation.availability.view"] },
      businessUnits: ["accommodation"],
    });
    const acc = context(["accommodation"]);
    expect(evaluateRouteAccess(PATH, owner(), acc).state).toBe("allowed");
    expect(evaluateRouteAccess(PATH, systemRole("GM"), acc).state).toBe("allowed");
    expect(evaluateRouteAccess(PATH, systemRole("FRONT_DESK"), acc).state).toBe("allowed");
    expect(evaluateRouteAccess(PATH, snapshotFor("BUILDING_VIEWER", ["accommodation.availability.view"]), acc).state).toBe("allowed");
    expect(evaluateRouteAccess(PATH, snapshotFor("UNRELATED", ["reports"]), acc).state).toBe("denied");
    expect(evaluateRouteAccess(PATH, owner(), context(["restaurant"])).state).toBe("denied");
  });
});

describe("UI-2 frontend-to-backend contract", () => {
  const route = read("routes/dashboard.accommodation.buildings.tsx");
  const inventoryRoute = read("routes/dashboard.rooms.tsx");
  const form = read("components/accommodation/BuildingFormSheet.tsx");
  const api = read("lib/api/accommodation.ts");
  const roomsApi = read("lib/api/tenants.ts");

  test("every building request names the selected property", () => {
    expect(api).toContain("/buildings${q(propertyId)}");
    expect(api).toContain("/buildings/${id}${q(propertyId)}");
    expect(api).toContain("/${active ? \"reactivate\" : \"deactivate\"}${q(propertyId)}");
  });

  test("unit assignment supports assign and remove through the existing room API", () => {
    expect(roomsApi).toContain('"buildingId"');
    expect(inventoryRoute).toContain("AccommodationUnitSheet");
    expect(inventoryRoute).toContain("listBuildings(filterPropertyId!)");
    expect(inventoryRoute).toContain('"NONE","No building"');
  });

  test("mutating controls use the capability map and access instructions remain permission-aware", () => {
    expect(route).toContain('canPerform(snapshot, "accommodation.manageInventory")');
    expect(route).toContain("building.hasAccessInstructions");
    expect(route).not.toMatch(/role\s*===/);
  });

  test("form mirrors server constraints including paired coordinates", () => {
    expect(form).toContain("120 characters or fewer");
    expect(form).toContain("32 characters or fewer");
    expect(form).toContain("two-letter country code");
    expect(form).toContain("Provide both latitude and longitude");
    expect(form).toContain("between -90 and 90");
    expect(form).toContain("between -180 and 180");
  });

  test("setup now links to buildings while stating that buildings remain optional", () => {
    const setup = read("routes/dashboard.accommodation.setup.tsx") + read("components/accommodation/SetupPanels.tsx");
    expect(setup).toContain('/dashboard/accommodation/buildings');
    expect(setup).toContain("Units still work without a building");
    expect(setup).not.toContain("Managing buildings arrives in the next update");
  });
});
