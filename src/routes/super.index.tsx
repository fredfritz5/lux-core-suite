import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { KpiCard } from "@/components/hospitality/kpi-card";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { StatusPill } from "@/components/hospitality/status-pill";
import { listTenantsWithHealth, reactivateTenant, suspendTenant } from "@/lib/api/super-admin";
import { currency, formatDate } from "@/lib/format";

export const Route = createFileRoute("/super/")({
  component: SuperOverview,
});

function SuperOverview() {
  const queryClient = useQueryClient();
  const tenants = useQuery({ queryKey: ["super-admin", "tenants"], queryFn: listTenantsWithHealth });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["super-admin", "tenants"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const suspend = useMutation({ mutationFn: suspendTenant, onSuccess: invalidate, onError });
  const reactivate = useMutation({ mutationFn: reactivateTenant, onSuccess: invalidate, onError });

  const rows = tenants.data ?? [];
  const totalProperties = rows.reduce((sum, t) => sum + t.propertyCount, 0);
  const totalReservations = rows.reduce((sum, t) => sum + t.reservationCount, 0);
  const activeCount = rows.filter((t) => !t.suspendedAt).length;

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Platform · Internal"
        title="Tenants"
        description="Every tenant on the platform, real activity, and account status."
      />

      <div className="grid gap-5 md:grid-cols-3">
        <KpiCard label="Tenants" value={rows.length.toString()} hint={`${activeCount} active`} />
        <KpiCard label="Properties" value={totalProperties.toLocaleString()} />
        <KpiCard label="Reservations" value={totalReservations.toLocaleString()} />
      </div>

      <GlassPanel className="mt-8 overflow-hidden">
        <div className="border-b border-white/5 p-5">
          <div className="text-eyebrow">All tenants</div>
          <h2 className="mt-1 font-display text-lg font-medium">Accounts</h2>
        </div>

        {tenants.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : rows.length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No tenants have signed up yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                  <th className="px-5 py-3">Tenant</th>
                  <th className="px-5 py-3">Signed up</th>
                  <th className="px-5 py-3">Properties</th>
                  <th className="px-5 py-3">Reservations</th>
                  <th className="px-5 py-3">Revenue</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {rows.map((t) => (
                  <tr key={t.id} className="transition-colors hover:bg-white/5">
                    <td className="px-5 py-3">
                      <div className="font-medium">{t.name}</div>
                      <div className="text-[11px] text-muted-foreground">{t.domain ?? `${t.slug}.*`}</div>
                    </td>
                    <td className="px-5 py-3 text-muted-foreground">{formatDate(t.createdAt)}</td>
                    <td className="px-5 py-3 tabular-nums">{t.propertyCount}</td>
                    <td className="px-5 py-3 tabular-nums">{t.reservationCount}</td>
                    <td className="px-5 py-3 font-display tabular-nums">{currency(t.revenue)}</td>
                    <td className="px-5 py-3">
                      <StatusPill tone={t.suspendedAt ? "danger" : "emerald"}>
                        {t.suspendedAt ? "Suspended" : "Active"}
                      </StatusPill>
                    </td>
                    <td className="px-5 py-3 text-right">
                      {t.suspendedAt ? (
                        <PrimaryButton
                          variant="emerald"
                          size="sm"
                          onClick={() => reactivate.mutate(t.id)}
                          disabled={reactivate.isPending}
                        >
                          Reactivate
                        </PrimaryButton>
                      ) : (
                        <PrimaryButton
                          variant="ghost"
                          size="sm"
                          onClick={() => suspend.mutate(t.id)}
                          disabled={suspend.isPending}
                        >
                          Suspend
                        </PrimaryButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
