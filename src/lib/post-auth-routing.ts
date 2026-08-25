import { roleHomePath } from "@/hooks/use-auth";
import { listProperties } from "@/lib/api/tenants";
import type { UserRole } from "@/lib/api/types";

// Same key use-property-context.tsx's PropertyProvider persists the
// selected branch under (and the same one lib/api/client.ts reads for the
// ambient x-property-id header) — duplicated here rather than imported,
// since this runs right after login/signup, before PropertyProvider has
// mounted, exactly like client.ts's own reason for reading it directly.
const SELECTED_PROPERTY_KEY = "hc_selected_property_id";

// Decides where a just-authenticated user lands, per Phase D2.5's branch
// routing rule (Section 12/13): a single-branch organization never sees an
// unnecessary selection screen — its one branch becomes the context
// automatically. A multi-branch organization sees "My Branches" first, so
// switching branches is a deliberate choice, not a surprise. Zero branches
// (a brand-new or internally-created tenant) falls back to the existing
// Properties page, unchanged from before branches existed as a concept.
export async function routeAfterAuth(role: UserRole): Promise<string> {
  const properties = await listProperties();

  if (properties.length === 1) {
    window.localStorage.setItem(SELECTED_PROPERTY_KEY, properties[0].id);
    return roleHomePath(role);
  }

  if (properties.length > 1) {
    return "/dashboard/branches";
  }

  return "/dashboard/properties";
}
