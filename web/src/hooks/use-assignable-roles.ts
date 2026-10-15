import { useQuery } from "@tanstack/react-query";
import { listRoles } from "@/lib/api/permissions";
import { roleLabel } from "@/lib/format";

// WP-8A2 — the roles offered in "Grant system access": every role this
// organization actually has (system AND custom, from GET /roles), not a
// hardcoded list of the 7 seeded keys — custom roles are first-class.
// Bypass roles (Owner, AI service) are never offered; the backend refuses
// them anyway. Offering a role is NOT a promise it can be granted: the
// backend's grant ceiling (WP-8A1) decides, and its 403 message ("You
// can't grant a role that has access you don't have yourself.") is shown
// to the user as-is.
const SYSTEM_FALLBACK = ["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"];

export function useAssignableRoles(): { key: string; label: string }[] {
  const roles = useQuery({ queryKey: ["roles"], queryFn: listRoles, staleTime: 60_000 });
  if (!roles.data) return SYSTEM_FALLBACK.map((key) => ({ key, label: roleLabel(key) }));
  return roles.data
    .filter((r) => !r.bypassesPermissionChecks)
    .map((r) => ({ key: r.key, label: r.isSystem ? roleLabel(r.key) : r.name || roleLabel(r.key) }));
}
