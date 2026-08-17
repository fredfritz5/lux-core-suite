import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Blocks, Loader2, Settings2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireSuperAuth, useSuperLogout } from "@/hooks/use-super-auth";
import {
  getBusinessUnitsOverview,
  listTenantsWithHealth,
  superAdminInstallBusinessUnit,
  superAdminSetBusinessUnitStatus,
  superAdminGetBusinessUnitConfig,
  superAdminSetBusinessUnitConfig,
} from "@/lib/api/super-admin";
import type { BusinessUnitInstallationStatus } from "@/lib/api/businessUnits";
import { SUPER_NAV } from "@/lib/super-nav";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/platform/business-units")({
  head: () => ({ meta: [{ title: "Business Units — Platform Console" }, { name: "robots", content: "noindex" }] }),
  component: BusinessUnitsPage,
});

const STATUS_STYLE: Record<BusinessUnitInstallationStatus, string> = {
  ACTIVE: "bg-primary text-primary-foreground",
  SUSPENDED: "bg-amber-500/15 text-amber-600",
  DISABLED: "bg-destructive/15 text-destructive",
};

function BusinessUnitsPage() {
  const { superAdmin, isLoading, isReady } = useRequireSuperAuth();
  const logout = useSuperLogout();
  const queryClient = useQueryClient();
  const overview = useQuery({ queryKey: ["super-admin", "business-units"], queryFn: getBusinessUnitsOverview, enabled: isReady });
  const tenants = useQuery({ queryKey: ["super-admin", "tenants"], queryFn: listTenantsWithHealth, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["super-admin", "business-units"] });
  const onError = (error: unknown) => toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const install = useMutation({
    mutationFn: ({ tenantId, businessUnitId }: { tenantId: string; businessUnitId: string }) => superAdminInstallBusinessUnit(tenantId, businessUnitId),
    onSuccess: () => {
      toast.success("Installed");
      invalidate();
    },
    onError,
  });
  const setStatus = useMutation({
    mutationFn: ({ tenantId, businessUnitId, status }: { tenantId: string; businessUnitId: string; status: BusinessUnitInstallationStatus }) =>
      superAdminSetBusinessUnitStatus(tenantId, businessUnitId, status),
    onSuccess: () => {
      toast.success("Status updated");
      invalidate();
    },
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const catalog = overview.data?.catalog ?? [];
  const installations = overview.data?.installations ?? [];
  const allTenants = tenants.data ?? [];

  return (
    <OpsShell brand="Platform" role={`Super Admin · ${superAdmin!.email}`} items={SUPER_NAV} accent="ink" onSignOut={() => logout.mutate()} search={false} notifications={false}>
      <h1 className="font-sans text-2xl font-semibold tracking-tight text-white">Business Units</h1>
      <p className="mt-2 text-sm text-white/60">
        Every Business Unit registered on the platform, which organizations have installed each one, and its
        lifecycle status. Purely platform-level controls — day-to-day operation of a Business Unit still belongs to
        the organization's own Owner.
      </p>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <StatCard label="Registered units" value={String(catalog.length)} tone="primary" />
        <StatCard label="Installations" value={String(installations.length)} tone="dark" />
        <StatCard
          label="Organizations covered"
          value={String(new Set(installations.map((i) => i.tenantId)).size)}
          tone="dark"
        />
      </div>

      {overview.isLoading ? (
        <div className="mt-8 grid h-48 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-6">
          {catalog.map((unit) => {
            const rows = installations.filter((i) => i.businessUnitId === unit.id);
            const notInstalled = allTenants.filter((t) => !rows.some((r) => r.tenantId === t.id));
            return (
              <Panel key={unit.id} title={unit.name}>
                <div className="flex items-start justify-between gap-3 px-6 pt-5">
                  <div className="flex items-start gap-3">
                    <Blocks className="h-5 w-5 text-subtle shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm text-subtle">{unit.description}</p>
                      <p className="mt-1 text-[11px] uppercase tracking-widest text-subtle">
                        id: {unit.id} · {unit.subscription?.requiresSubscription ? `requires subscription (${unit.subscription.tier})` : "no subscription required"}
                      </p>
                    </div>
                  </div>
                  {notInstalled.length > 0 && (
                    <InstallDialog
                      unitId={unit.id}
                      unitName={unit.name}
                      candidates={notInstalled}
                      onInstall={(tenantId) => install.mutate({ tenantId, businessUnitId: unit.id })}
                      pending={install.isPending}
                    />
                  )}
                </div>
                {rows.length === 0 ? (
                  <p className="px-6 py-6 text-sm text-subtle">No organization has installed this unit yet.</p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                          <th className="px-6 py-3">Organization</th>
                          <th className="px-6 py-3">Installed</th>
                          <th className="px-6 py-3">Status</th>
                          <th className="px-6 py-3" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {rows.map((row) => (
                          <tr key={row.tenantId} className="hover:bg-stone/60 transition">
                            <td className="px-6 py-3">
                              <div className="font-medium">{row.tenantName}</div>
                              <div className="text-[11px] text-subtle">{row.tenantSlug}</div>
                            </td>
                            <td className="px-6 py-3 text-subtle">{new Date(row.installedAt).toLocaleDateString()}</td>
                            <td className="px-6 py-3">
                              <span className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_STYLE[row.status]}`}>
                                {row.status}
                              </span>
                            </td>
                            <td className="px-6 py-3 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <ConfigDialog tenantId={row.tenantId} businessUnitId={unit.id} tenantName={row.tenantName} />
                                {row.status !== "ACTIVE" && (
                                  <button
                                    onClick={() => setStatus.mutate({ tenantId: row.tenantId, businessUnitId: unit.id, status: "ACTIVE" })}
                                    disabled={setStatus.isPending}
                                    className="btn-primary text-xs"
                                  >
                                    Activate
                                  </button>
                                )}
                                {row.status !== "SUSPENDED" && (
                                  <button
                                    onClick={() => setStatus.mutate({ tenantId: row.tenantId, businessUnitId: unit.id, status: "SUSPENDED" })}
                                    disabled={setStatus.isPending}
                                    className="btn-ghost text-xs"
                                  >
                                    Suspend
                                  </button>
                                )}
                                {row.status !== "DISABLED" && (
                                  <button
                                    onClick={() => setStatus.mutate({ tenantId: row.tenantId, businessUnitId: unit.id, status: "DISABLED" })}
                                    disabled={setStatus.isPending}
                                    className="btn-ghost text-xs text-destructive"
                                  >
                                    Disable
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
            );
          })}
        </div>
      )}
    </OpsShell>
  );
}

function InstallDialog({
  unitId,
  unitName,
  candidates,
  onInstall,
  pending,
}: {
  unitId: string;
  unitName: string;
  candidates: { id: string; name: string; slug: string }[];
  onInstall: (tenantId: string) => void;
  pending: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-xs shrink-0">Install for organization</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Install {unitName} for...</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2 max-h-72 overflow-y-auto">
          {candidates.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                onInstall(t.id);
                setOpen(false);
              }}
              disabled={pending}
              className="text-left border border-hairline px-4 py-2.5 text-sm hover:bg-stone/60 transition"
            >
              <div className="font-medium">{t.name}</div>
              <div className="text-[11px] text-subtle">{t.slug}</div>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ConfigDialog({ tenantId, businessUnitId, tenantName }: { tenantId: string; businessUnitId: string; tenantName: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("{}");
  const queryClient = useQueryClient();

  const config = useQuery({
    queryKey: ["super-admin", "business-unit-config", tenantId, businessUnitId],
    queryFn: () => superAdminGetBusinessUnitConfig(tenantId, businessUnitId),
    enabled: open,
  });

  const save = useMutation({
    mutationFn: (settings: Record<string, unknown>) => superAdminSetBusinessUnitConfig(tenantId, businessUnitId, settings),
    onSuccess: () => {
      toast.success("Configuration saved");
      queryClient.invalidateQueries({ queryKey: ["super-admin", "business-unit-config", tenantId, businessUnitId] });
      setOpen(false);
    },
    onError: () => toast.error("Could not save — check it's valid JSON."),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next && config.data?.settings) setText(JSON.stringify(config.data.settings, null, 2));
      }}
    >
      <DialogTrigger className="btn-ghost text-xs">
        <Settings2 className="h-3.5 w-3.5" /> Config
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Configuration — {tenantName}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          A generic JSON settings bag for this Business Unit's installation — no fixed schema this phase.
        </p>
        {config.isLoading ? (
          <div className="grid h-24 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-subtle" />
          </div>
        ) : (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={10}
            spellCheck={false}
            className="w-full border border-hairline bg-background px-3 py-2 text-sm font-mono"
          />
        )}
        <button
          onClick={() => {
            try {
              const parsed = JSON.parse(text);
              save.mutate(parsed);
            } catch {
              toast.error("That isn't valid JSON.");
            }
          }}
          disabled={save.isPending}
          className="btn-primary mt-2 justify-center"
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
        </button>
      </DialogContent>
    </Dialog>
  );
}
