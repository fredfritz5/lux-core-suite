import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Truck } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { getTransportationDashboard } from "@/lib/api/transportationVehicles";

export const Route = createFileRoute("/dashboard/transportation/")({
  head: () => ({ meta: [{ title: "Transportation Dashboard — Admin" }, { name: "robots", content: "noindex" }] }),
  component: TransportationDashboardPage,
});

function TransportationDashboardPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const stats = useQuery({
    queryKey: ["transportation", "dashboard", filterPropertyId],
    queryFn: getTransportationDashboard,
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const data = stats.data;

  return (
    <OpsShell brand="Hospitality" role={`Transportation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Truck className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Transportation Dashboard</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Vehicles, drivers, services, and locations, at a glance.</p>

      {stats.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 md:grid-cols-4">
            <StatCard label="Vehicles available" value={`${data.availableVehicleCount} / ${data.vehicleCount}`} tone="primary" />
            <StatCard label="Drivers" value={String(data.driverCount)} tone="dark" />
            <StatCard
              label="Services active"
              value={`${data.activeServices} / ${data.totalServices}`}
              sub={`${data.serviceCategoryCount} categories`}
              tone="dark"
            />
            <StatCard label="Locations" value={String(data.locationCount)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Get set up">
              <div className="grid gap-3 p-6 text-sm">
                <Link to="/dashboard/transportation/vehicles" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Add your vehicles
                </Link>
                <Link to="/dashboard/transportation/drivers" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Add drivers
                </Link>
                <Link to="/dashboard/transportation/locations" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Set up pickup, drop-off, and airport locations
                </Link>
                <Link to="/dashboard/transportation/service-categories" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Create service categories
                </Link>
                <Link to="/dashboard/transportation/services" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Build your transfer services and pricing
                </Link>
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
