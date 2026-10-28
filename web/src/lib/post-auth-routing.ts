import { listProperties } from "@/lib/api/tenants";
import { getPermissionCatalog } from "@/lib/api/permissions";
import { getMyBusinessUnits } from "@/lib/api/businessUnits";
import { hasDerived, snapshotFromCatalog } from "@/lib/capabilities/model";
import { RESTRICTED_LANDING, resolveLanding } from "@/lib/capabilities/landing";
import { chooseRestrictedBranch } from "@/lib/branch-choice";

// Same key use-property-context.tsx's PropertyProvider persists the
// selected branch under (and the same one lib/api/client.ts reads for the
// ambient x-property-id header) — duplicated here rather than imported,
// since this runs right after login/signup, before PropertyProvider has
// mounted, exactly like client.ts's own reason for reading it directly.
const SELECTED_PROPERTY_KEY = "hc_selected_property_id";
const ALL_PROPERTIES = "ALL";

// WP-8A2 — decides where a just-authenticated user lands from what the
// SERVER says they can do (GET /permissions/catalog) and which business
// units are active at the branch they will work in (GET
// /my-business-units) — never from the role name. See
// lib/capabilities/landing.ts for the priority order.
//
// Branch rules (unchanged from the owner/branch property-boundary work):
//   - portfolio scope (the backend's UNRESTRICTED branch scope) starts at
//     organization level ("All properties");
//   - everyone else must resolve to exactly one branch; zero (no branch
//     assignment in a multi-branch tenant) or an unexpected many fails
//     closed to the access-unavailable screen without exposing a branch
//     directory.
// Any failure to load authority also fails closed to that screen.
export async function routeAfterAuth(): Promise<string> {
  try {
    const catalog = await getPermissionCatalog();
    const snapshot = snapshotFromCatalog(catalog);
    const properties = await listProperties();

    if (hasDerived(snapshot, "platform.portfolio")) {
      // UX-1 — a business with exactly one property has no portfolio to
      // choose from: open that property's daily workspace directly. The
      // Portfolio view stays one click away (header "Portfolio" link).
      if (properties.length === 1) {
        window.localStorage.setItem(SELECTED_PROPERTY_KEY, properties[0].id);
        return await landingForBranch(properties[0].id, catalog);
      }
      window.localStorage.setItem(SELECTED_PROPERTY_KEY, ALL_PROPERTIES);
      const units = await getMyBusinessUnits(undefined);
      return resolveLanding(snapshot, {
        activeUnits: new Set(units.map((u) => u.id)),
        propertySelected: false,
        canSelectBranch: properties.length > 1,
      });
    }

    // WP-8C — a restricted login may have several branches (primary + role
    // assignments). Open the default one; the branch switcher offers the rest.
    const propertyId = chooseRestrictedBranch(properties, window.localStorage.getItem(SELECTED_PROPERTY_KEY));
    if (!propertyId) return RESTRICTED_LANDING;
    window.localStorage.setItem(SELECTED_PROPERTY_KEY, propertyId);
    // With a single branch the catalog already describes it; with several, fetch it for the chosen branch.
    return await landingForBranch(propertyId, properties.length === 1 ? catalog : undefined);
  } catch {
    return RESTRICTED_LANDING;
  }
}

// Where to go after deliberately opening one branch (My Branches page).
export async function landingForBranch(propertyId: string, catalog?: Awaited<ReturnType<typeof getPermissionCatalog>>): Promise<string> {
  try {
    const snapshot = snapshotFromCatalog(catalog ?? (await getPermissionCatalog()));
    const units = await getMyBusinessUnits(propertyId);
    return resolveLanding(snapshot, {
      activeUnits: new Set(units.map((u) => u.id)),
      propertySelected: true,
      canSelectBranch: false,
    });
  } catch {
    return RESTRICTED_LANDING;
  }
}
