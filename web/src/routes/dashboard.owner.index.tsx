import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { listProperties, listRooms } from "@/lib/api/tenants";
import { listPayments } from "@/lib/api/payments";
import { getDashboardReport } from "@/lib/api/reports";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/dashboard/owner/")({
  head: () => ({
    meta: [{ title: "Owner Portfolio — Hospitality Core" }, { name: "robots", content: "noindex" }],
  }),
  component: OwnerPage,
});

function OwnerPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);

  // Deliberately unscoped by property — this is the cross-portfolio view,
  // broken out per-property in the table below.
  const properties = useQuery({
    queryKey: ["properties"],
    queryFn: listProperties,
    enabled: isReady,
  });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms(), enabled: isReady });
  const payments = useQuery({
    queryKey: ["payments"],
    queryFn: () => listPayments(),
    enabled: isReady,
  });
  const report = useQuery({
    queryKey: ["reports", "dashboard"],
    queryFn: () => getDashboardReport(),
    enabled: isReady,
  });

  const rows = useMemo(() => {
    return (properties.data ?? []).map((p) => {
      const propertyRooms = (rooms.data ?? []).filter((r) => r.propertyId === p.id);
      const occupied = propertyRooms.filter((r) => r.status === "OCCUPIED").length;
      const revenue = (payments.data ?? [])
        .filter((pay) => pay.status === "COMPLETED" && pay.reservation?.propertyId === p.id)
        .reduce((sum, pay) => sum + Number(pay.amount), 0);
      return {
        property: p,
        rooms: propertyRooms.length,
        occupancy: propertyRooms.length > 0 ? (occupied / propertyRooms.length) * 100 : 0,
        revenue,
      };
    });
  }, [properties.data, rooms.data, payments.data]);

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const busy = properties.isLoading || rooms.isLoading || payments.isLoading || report.isLoading;
  const totalRooms = rooms.data?.length ?? 0;
  const totalRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);
  const avgOccupancy = report.data?.occupancy ?? 0;

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={[]} navRole={user!.role}>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div>
          <div className="eyebrow !text-primary">Portfolio</div>
          <h1 className="font-sans text-2xl font-semibold tracking-tight mt-2">
            {(properties.data?.length ?? 0) > 1
              ? `${properties.data!.length} properties. One view.`
              : (properties.data?.[0]?.name ?? "Your property")}
          </h1>
        </div>
      </div>

      {busy ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Properties"
              value={String(properties.data?.length ?? 0)}
              tone="primary"
            />
            <StatCard label="Rooms in inventory" value={String(totalRooms)} tone="dark" />
            <StatCard label="Blended occupancy" value={`${avgOccupancy}%`} tone="dark" />
            <StatCard
              label="Portfolio revenue"
              value={currency(totalRevenue, { compact: true })}
              tone="dark"
            />
          </div>

          <div className="mt-8">
            <Panel title="Property performance">
              {rows.length === 0 ? (
                <p className="p-8 text-center text-sm text-subtle">No properties yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                        <th className="px-6 py-3">Property</th>
                        <th className="px-6 py-3">Rooms</th>
                        <th className="px-6 py-3">Occupancy</th>
                        <th className="px-6 py-3 text-right">Revenue collected</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {rows.map(({ property: p, rooms: roomCount, occupancy, revenue }) => (
                        <tr key={p.id} className="hover:bg-stone/60 transition">
                          <td className="px-6 py-4 font-medium">{p.name}</td>
                          <td className="px-6 py-4 tabular-nums">{roomCount}</td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className="h-1 w-24 overflow-hidden rounded-full bg-hairline">
                                <div
                                  className="h-full bg-primary"
                                  style={{ width: `${occupancy}%` }}
                                />
                              </div>
                              <span className="w-12 tabular-nums text-subtle">
                                {occupancy.toFixed(1)}%
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4 text-right font-semibold tabular-nums">
                            {currency(revenue, { compact: true })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
