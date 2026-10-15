import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Users } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { BusinessUnitStaffPanel } from "@/components/ops/BusinessUnitStaffPanel";
import { BusinessUnitLeavePanel } from "@/components/ops/BusinessUnitLeavePanel";
import { BusinessUnitPermissionsPanel } from "@/components/ops/BusinessUnitPermissionsPanel";
import { useRequireAuth } from "@/hooks/use-auth";
import { useHasDerived } from "@/hooks/use-capabilities";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/restaurant/staff")({
  head: () => ({ meta: [{ title: "Staff | Restaurant" }, { name: "robots", content: "noindex" }] }),
  component: RestaurantStaffPage,
});

function RestaurantStaffPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  // WP-8A2 — the grid API is requireRole("OWNER") server-side; mirrored by the
  // derived capability, not a role-name check in this page.
  const canAdministerPermissions = useHasDerived("platform.ownerAdministration");

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Users className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Staff</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Kitchen and waitstaff: profile, contact, responsibilities, and time off, all in one place.</p>

      <BusinessUnitStaffPanel businessUnitId="restaurant" businessUnitLabel="Restaurant" />
      <BusinessUnitLeavePanel businessUnitId="restaurant" businessUnitLabel="Restaurant" />
      {canAdministerPermissions && <BusinessUnitPermissionsPanel businessUnitId="restaurant" businessUnitLabel="Restaurant" />}
    </OpsShell>
  );
}
