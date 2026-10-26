import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueries } from "@tanstack/react-query";
import { ArrowRight, Loader2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { landingForBranch } from "@/lib/post-auth-routing";
import { listRooms } from "@/lib/api/tenants";
import { summariseRooms } from "@/lib/accommodation/inventory";

// AC-S3 — the Owner's Accommodation Portfolio: each branch with its real room counts, and a way into it.
// (It used to manage operating models and setup readiness per branch.)
export const Route = createFileRoute("/dashboard/owner/accommodation")({
  head: () => ({ meta: [{ title: "Accommodation Portfolio | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: OwnerAccommodationPage,
});

function OwnerAccommodationPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const items = useNavForRole();
  const navigate = useNavigate();
  const { properties, setSelectedPropertyId } = usePropertyContext();

  const roomQueries = useQueries({
    queries: properties.map((property) => ({
      queryKey: ["rooms", property.id],
      queryFn: () => listRooms(property.id),
      enabled: isReady,
    })),
  });

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  }
  if (!user) return null;

  const enter = async (propertyId: string) => {
    setSelectedPropertyId(propertyId);
    navigate({ to: await landingForBranch(propertyId) });
  };

  return (
    <OpsShell brand="Accommodation" role={`Owner · ${user.email}`} items={items} breadcrumbs={[{ label: "Portfolio" }, { label: "Accommodation" }]}>
      <PageHeader title="Accommodation Portfolio" subtitle="Your branches and their rooms. Open a branch to work inside it." />
      <div className="mt-5">
        <Panel title={`Branches · ${properties.length}`}>
          {properties.length === 0 ? (
            <p className="p-5 text-sm text-subtle">No branches yet.</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {properties.map((property, index) => {
                const query = roomQueries[index];
                const summary = query?.data ? summariseRooms(query.data) : null;
                return (
                  <li key={property.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="font-medium">{property.name}</p>
                      <p className="text-sm text-subtle">
                        {query?.isError ? "Rooms could not be loaded" : summary && query?.data ? `${query.data.length} rooms · ${summary.occupied} occupied · ${summary.available} ready to sell · ${summary.needsCleaning} need cleaning` : "Loading rooms…"}
                      </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => void enter(property.id)}>Open branch <ArrowRight className="ml-1 h-3.5 w-3.5" /></Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
