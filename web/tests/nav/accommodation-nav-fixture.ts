import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BusinessUnitSummary } from "../../src/lib/api/businessUnits";

// The Accommodation unit's contributed menu, read from the backend definition itself (the one the server sends
// to GET /my-business-units), so these tests judge the real list and not a copy of it.
const definition = readFileSync(join(import.meta.dir, "../../../backend/src/modules/businessUnits/definitions/accommodation.ts"), "utf8");

export const accommodationNavigation = [...definition.matchAll(/^\s*\{ label: "([^"]+)", to: "([^"]+)", icon: "([^"]+)", section: "([^"]+)"(?:, roles: \[[^\]]*\])?(?:, resource: "([^"]+)")? \},?\s*$/gm)].map((m) => ({
  label: m[1],
  to: m[2],
  icon: m[3],
  section: m[4],
  order: 0,
  ...(m[5] ? { resource: m[5] } : {}),
}));

export const accommodationUnit = (): Pick<BusinessUnitSummary, "id" | "name" | "icon" | "navigation" | "order"> => ({
  id: "accommodation",
  name: "Accommodation",
  icon: "BedDouble",
  navigation: accommodationNavigation as never,
  order: 1,
});
