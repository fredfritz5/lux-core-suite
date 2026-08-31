import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Settings as SettingsIcon } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { getBusinessUnitConfig, setBusinessUnitConfig } from "@/lib/api/businessUnits";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/transportation/settings")({
  head: () => ({ meta: [{ title: "Settings — Transportation" }, { name: "robots", content: "noindex" }] }),
  component: TransportationSettingsPage,
});

// Stored in the same generic BusinessUnitInstallation.settings JSON bag
// every Business Unit uses — no new backend endpoint for this page, same
// mechanism as every prior unit's settings page. dispatchPolicy is this
// unit's own field (in place of the generic "cancellationPolicy"/
// "housePolicy"/"turnaroundPolicy"/"poolPolicy" other units use) — a
// place for real pickup-confirmation/cancellation policy text.
interface TransportationSettings {
  openingTime?: string;
  closingTime?: string;
  currency?: string;
  dispatchPolicy?: string;
  // Gap-closure — Transportation bookings now apply these the same way
  // Restaurant's already do (see
  // transferBookingService.applyTaxAndServiceCharge); this is the only
  // place they're configured, matching Restaurant's own settings page
  // exactly.
  taxRatePercent?: string;
  serviceChargePercent?: string;
}

function TransportationSettingsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const config = useQuery({
    queryKey: ["business-units", "transportation", "config"],
    queryFn: () => getBusinessUnitConfig("transportation"),
    enabled: isReady,
  });

  const [form, setForm] = useState<TransportationSettings>({});

  useEffect(() => {
    if (config.data?.settings) setForm(config.data.settings as TransportationSettings);
  }, [config.data]);

  const save = useMutation({
    mutationFn: () => setBusinessUnitConfig("transportation", { ...form }),
    onSuccess: () => toast.success("Settings saved"),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not save settings."),
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Transportation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <SettingsIcon className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Transportation Settings</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Operating hours, currency, and dispatch policy.</p>

      {config.isLoading ? (
        <div className="mt-16 grid h-32 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 max-w-xl">
          <Panel title="Configuration">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                save.mutate();
              }}
              className="grid gap-4 p-6"
            >
              <div className="grid grid-cols-2 gap-4">
                <label className="grid gap-1.5 text-sm">
                  <span className="text-subtle">Opening time</span>
                  <input
                    type="time"
                    value={form.openingTime ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, openingTime: e.target.value }))}
                    className="border border-hairline bg-background px-3 py-2"
                  />
                </label>
                <label className="grid gap-1.5 text-sm">
                  <span className="text-subtle">Closing time</span>
                  <input
                    type="time"
                    value={form.closingTime ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, closingTime: e.target.value }))}
                    className="border border-hairline bg-background px-3 py-2"
                  />
                </label>
              </div>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Currency</span>
                <input
                  value={form.currency ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}
                  placeholder="KES"
                  className="border border-hairline bg-background px-3 py-2"
                />
              </label>
              <div className="grid grid-cols-2 gap-4">
                <label className="grid gap-1.5 text-sm">
                  <span className="text-subtle">Tax rate (%)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.taxRatePercent ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, taxRatePercent: e.target.value }))}
                    className="border border-hairline bg-background px-3 py-2"
                  />
                </label>
                <label className="grid gap-1.5 text-sm">
                  <span className="text-subtle">Service charge (%)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={form.serviceChargePercent ?? ""}
                    onChange={(e) => setForm((f) => ({ ...f, serviceChargePercent: e.target.value }))}
                    className="border border-hairline bg-background px-3 py-2"
                  />
                </label>
              </div>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Dispatch policy</span>
                <textarea
                  value={form.dispatchPolicy ?? ""}
                  onChange={(e) => setForm((f) => ({ ...f, dispatchPolicy: e.target.value }))}
                  rows={4}
                  placeholder="Drivers must confirm pickup 15 minutes in advance. Cancellations within 2 hours of pickup are non-refundable…"
                  className="border border-hairline bg-background px-3 py-2"
                />
              </label>
              <button type="submit" disabled={save.isPending} className="btn-primary justify-center disabled:opacity-50">
                {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save settings"}
              </button>
            </form>
          </Panel>
        </div>
      )}
    </OpsShell>
  );
}
