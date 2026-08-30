import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Users } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { BusinessUnitStaffPanel } from "@/components/ops/BusinessUnitStaffPanel";
import { BusinessUnitLeavePanel } from "@/components/ops/BusinessUnitLeavePanel";
import { BusinessUnitPermissionsPanel } from "@/components/ops/BusinessUnitPermissionsPanel";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/restaurant/staff")({
  head: () => ({ meta: [{ title: "Staff — Restaurant" }, { name: "robots", content: "noindex" }] }),
  component: RestaurantStaffPage,
});

function RestaurantStaffPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");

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
      <p className="mt-2 text-sm text-subtle">Kitchen and waitstaff — profile, contact, responsibilities, and time off, all in one place.</p>

      <BusinessUnitStaffPanel businessUnitId="restaurant" businessUnitLabel="Restaurant" />
      <BusinessUnitLeavePanel businessUnitId="restaurant" businessUnitLabel="Restaurant" />
      {user!.role === "OWNER" && <BusinessUnitPermissionsPanel businessUnitId="restaurant" businessUnitLabel="Restaurant" />}
    </OpsShell>
  );
}
