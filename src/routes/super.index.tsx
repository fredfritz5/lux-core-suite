import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Settings2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { KpiCard } from "@/components/hospitality/kpi-card";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { StatusPill } from "@/components/hospitality/status-pill";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  listTenantsWithHealth,
  reactivateTenant,
  setTenantFacilityTypes,
  suspendTenant,
  type TenantHealth,
} from "@/lib/api/super-admin";
import { currency, formatDate } from "@/lib/format";
import type { FacilityType } from "@/lib/api/types";

export const Route = createFileRoute("/super/")({
  component: SuperOverview,
});

const ALL_FACILITY_TYPES: { value: FacilityType; label: string }[] = [
  { value: "EVENT_SPACE", label: "Event space" },
  { value: "CONFERENCE_ROOM", label: "Conference room" },
  { value: "POOL", label: "Pool" },
  { value: "GYM", label: "Gym" },
  { value: "SPA", label: "Spa" },
  { value: "RESTAURANT_TABLE", label: "Restaurant table" },
  { value: "OTHER", label: "Other" },
];

// The single-click plan/tier gate: which facility types a tenant is even
// allowed to use. The tenant's own admin still has to actually create one
// for it to show up anywhere — this only controls whether the option
// exists at all.
function FacilityTypesDialog({ tenant }: { tenant: TenantHealth }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<FacilityType[]>(tenant.enabledFacilityTypes);
  const queryClient = useQueryClient();

  const save = useMutation({
    mutationFn: () => setTenantFacilityTypes(tenant.id, selected),
    onSuccess: () => {
      toast.success("Facility types updated");
      queryClient.invalidateQueries({ queryKey: ["super-admin", "tenants"] });
      setOpen(false);
    },
    onError: () => toast.error("Could not update facility types. Please try again."),
  });

  const toggle = (type: FacilityType) => {
    setSelected((prev) => (prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type]));
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setSelected(tenant.enabledFacilityTypes);
      }}
    >
      <DialogTrigger asChild>
        <PrimaryButton variant="ghost" size="sm">
          <Settings2 className="h-3.5 w-3.5" /> Facilities
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Facility types for {tenant.name}</DialogTitle>
          <DialogDescription>
            Which amenity types this tenant can create and offer to guests — event space, pool, gym, and so on.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {ALL_FACILITY_TYPES.map((t) => (
            <div key={t.value} className="flex items-center gap-2">
              <Checkbox
                id={`facility-${t.value}`}
                checked={selected.includes(t.value)}
                onCheckedChange={() => toggle(t.value)}
              />
              <Label htmlFor={`facility-${t.value}`} className="text-sm font-normal">
                {t.label}
              </Label>
            </div>
          ))}
        </div>
        <DialogFooter>
          <PrimaryButton variant="emerald" size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save
          </PrimaryButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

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
                      <div className="text-[11px] text-muted-foreground">{t.domain ?? "Not connected"}</div>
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
                      <div className="flex items-center justify-end gap-2">
                        <FacilityTypesDialog tenant={t} />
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
                      </div>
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
