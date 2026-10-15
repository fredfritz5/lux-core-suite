import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Users } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { BusinessUnitStaffPanel } from "@/components/ops/BusinessUnitStaffPanel";
import { BusinessUnitLeavePanel } from "@/components/ops/BusinessUnitLeavePanel";
import { BusinessUnitPermissionsPanel } from "@/components/ops/BusinessUnitPermissionsPanel";
import { useRequireAuth } from "@/hooks/use-auth";
import { useHasDerived } from "@/hooks/use-capabilities";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/accommodation/staff")({
  head: () => ({ meta: [{ title: "Staff | Accommodation" }, { name: "robots", content: "noindex" }] }),
  component: AccommodationStaffPage,
});

function AccommodationStaffPage() {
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
    <OpsShell brand="Hospitality" role={`Accommodation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Users className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Staff</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Front desk and housekeeping staff: profile, contact, responsibilities, and time off, all in one place.</p>

      <BusinessUnitStaffPanel businessUnitId="accommodation" businessUnitLabel="Accommodation" />
      <BusinessUnitLeavePanel businessUnitId="accommodation" businessUnitLabel="Accommodation" />
      {canAdministerPermissions && <BusinessUnitPermissionsPanel businessUnitId="accommodation" businessUnitLabel="Accommodation" />}
    </OpsShell>
  );
}
