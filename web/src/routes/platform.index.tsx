import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Settings2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireSuperAuth, useSuperLogout } from "@/hooks/use-super-auth";
import {
  Dialog,
  DialogContent,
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
import { SUPER_NAV } from "@/lib/super-nav";
import { currency } from "@/lib/format";
import type { FacilityType } from "@/lib/api/types";

export const Route = createFileRoute("/platform/")({
  head: () => ({
    meta: [
      { title: "Platform Console — Hospitality Core" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SuperPage,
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

function SuperPage() {
  const { superAdmin, isLoading, isReady } = useRequireSuperAuth();
  const logout = useSuperLogout();
  const queryClient = useQueryClient();

  const tenants = useQuery({
    queryKey: ["super-admin", "tenants"],
    queryFn: listTenantsWithHealth,
    enabled: isReady,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["super-admin", "tenants"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");
  const suspend = useMutation({ mutationFn: suspendTenant, onSuccess: invalidate, onError });
  const reactivate = useMutation({ mutationFn: reactivateTenant, onSuccess: invalidate, onError });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const rows = tenants.data ?? [];
  const totalProperties = rows.reduce((sum, t) => sum + t.propertyCount, 0);
  const totalReservations = rows.reduce((sum, t) => sum + t.reservationCount, 0);
  const activeCount = rows.filter((t) => !t.suspendedAt).length;

  return (
    <OpsShell
      brand="Platform"
      role={`Super Admin · ${superAdmin!.email}`}
      items={SUPER_NAV}
      accent="ink"
      onSignOut={() => logout.mutate()}
      search={false}
      notifications={false}
    >
      <div className="flex items-center gap-3">
        <h1 className="font-sans text-2xl font-semibold tracking-tight text-white">Tenants</h1>
      </div>
      <p className="mt-2 text-sm text-white/60">
        Every tenant on the platform, real activity, and account status.
      </p>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <StatCard
          label="Tenants"
          value={String(rows.length)}
          sub={`${activeCount} active`}
          tone="primary"
        />
        <StatCard label="Properties" value={totalProperties.toLocaleString()} tone="dark" />
        <StatCard label="Reservations" value={totalReservations.toLocaleString()} tone="dark" />
      </div>

      <div className="mt-8">
        <Panel title="Accounts">
          {tenants.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No tenants have signed up yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                    <th className="px-6 py-3">Tenant</th>
                    <th className="px-6 py-3">Signed up</th>
                    <th className="px-6 py-3">Properties</th>
                    <th className="px-6 py-3">Reservations</th>
                    <th className="px-6 py-3">Revenue</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {rows.map((t) => (
                    <tr key={t.id} className="hover:bg-stone/60 transition">
                      <td className="px-6 py-3">
                        <div className="font-medium">{t.name}</div>
                        <div className="text-[11px] text-subtle">{t.domain ?? "Not connected"}</div>
                      </td>
                      <td className="px-6 py-3 text-subtle">
                        {new Date(t.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-6 py-3 tabular-nums">{t.propertyCount}</td>
                      <td className="px-6 py-3 tabular-nums">{t.reservationCount}</td>
                      <td className="px-6 py-3 font-semibold tabular-nums">
                        {currency(Number(t.revenue))}
                      </td>
                      <td className="px-6 py-3">
                        <span
                          className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                            t.suspendedAt
                              ? "bg-destructive/15 text-destructive"
                              : "bg-primary text-primary-foreground"
                          }`}
                        >
                          {t.suspendedAt ? "Suspended" : "Active"}
                        </span>
                      </td>
                      <td className="px-6 py-3 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <FacilityTypesDialog tenant={t} />
                          {t.suspendedAt ? (
                            <button
                              onClick={() => reactivate.mutate(t.id)}
                              disabled={reactivate.isPending}
                              className="btn-primary text-xs"
                            >
                              Reactivate
                            </button>
                          ) : (
                            <button
                              onClick={() => suspend.mutate(t.id)}
                              disabled={suspend.isPending}
                              className="btn-ghost text-xs"
                            >
                              Suspend
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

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
      <DialogTrigger className="btn-ghost text-xs">
        <Settings2 className="h-3.5 w-3.5" /> Facilities
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Facility types for {tenant.name}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Which amenity types this tenant can create and offer to guests — event space, pool, gym,
          and so on.
        </p>
        <div className="grid gap-3">
          {ALL_FACILITY_TYPES.map((t) => (
            <label key={t.value} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={selected.includes(t.value)}
                onCheckedChange={() => toggle(t.value)}
              />
              {t.label}
            </label>
          ))}
        </div>
        <button
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="btn-primary mt-2 justify-center"
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
        </button>
      </DialogContent>
    </Dialog>
  );
}
