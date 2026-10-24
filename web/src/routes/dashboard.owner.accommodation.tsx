import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Loader2, Settings2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { ErrorState } from "@/components/shared/ErrorState";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { OperatingModelsSheet } from "@/components/accommodation/OperatingModelsSheet";
import { getOwnerAccommodationPortfolio, setOwnerAccommodationModels, getModelReadiness, accommodationKeys } from "@/lib/api/accommodation";
import { ModelReadinessList } from "@/components/accommodation/ModelReadinessList";
import { anyModelReady } from "@/lib/model-readiness";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { landingForBranch } from "@/lib/post-auth-routing";
import { MODEL_LABEL, MODEL_ORDER, MODEL_SOURCE_LABEL } from "@/lib/accommodation-taxonomy";
import type { AccommodationOperatingModel } from "@/lib/api/types";

const sameModels = (left: AccommodationOperatingModel[], right: AccommodationOperatingModel[]) =>
  left.length === right.length && left.every((model) => right.includes(model));

function setupLabel(status: string) {
  return ({ DONE: "Configured", DEFAULTED: "Using default", OPTIONAL: "Optional", TODO: "Needs setup", BASE_PRICE_ONLY: "Limited support", NOT_AVAILABLE_YET: "Not available" } as Record<string, string>)[status] ?? "Needs review";
}

export const Route = createFileRoute("/dashboard/owner/accommodation")({
  head: () => ({ meta: [{ title: "Accommodation Portfolio | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: OwnerAccommodationPage,
});

function OwnerAccommodationPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const items = useNavForRole();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { setSelectedPropertyId } = usePropertyContext();
  const [selectedModels, setSelectedModels] = useState<AccommodationOperatingModel[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);
  const portfolio = useQuery({
    queryKey: [...accommodationKeys.all, "owner-portfolio"],
    queryFn: getOwnerAccommodationPortfolio,
    enabled: isReady,
  });

  useEffect(() => {
    if (portfolio.data) setSelectedModels(portfolio.data.organizationModels.effective.active);
  }, [portfolio.data]);

  const saveDefaults = useMutation({
    mutationFn: () => setOwnerAccommodationModels(selectedModels),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [...accommodationKeys.all] });
    },
  });

  const rows = portfolio.data?.branches ?? [];
  // Server-derived readiness for each branch's enabled models (UX-2). Read-only; one request per branch.
  const readinessQueries = useQueries({
    queries: rows.map((row) => ({ queryKey: accommodationKeys.readiness(row.property.id), queryFn: () => getModelReadiness(row.property.id), enabled: isReady })),
  });
  const activeBranch = rows.find((row) => row.property.id === activeBranchId);
  const totals = useMemo(() => ({
    branches: rows.length,
    units: rows.reduce((sum, row) => sum + row.setup.units.total, 0),
    staff: rows.reduce((sum, row) => sum + row.setup.staffAssigned, 0),
    attention: rows.reduce((sum, row) => sum + row.setup.warnings.length, 0),
  }), [rows]);

  const enterBranch = async (propertyId: string) => {
    setSelectedPropertyId(propertyId);
    await navigate({ to: await landingForBranch(propertyId) });
  };

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  }

  return (
    <OpsShell brand="Portfolio.Core" role={`Owner · ${user!.email}`} items={items} propertySwitcher={false} breadcrumbs={[{ label: "Portfolio" }, { label: "Accommodation" }]}>
      <PageHeader title="Accommodation portfolio" subtitle="Review accommodation branches together, set business defaults, and enter a branch for its isolated day-to-day workspace." />

      {portfolio.isLoading ? (
        <div className="mt-6 flex items-center gap-3 rounded-xl border border-hairline bg-card p-6 text-subtle"><Loader2 className="h-5 w-5 animate-spin" /> Loading your accommodation branches…</div>
      ) : portfolio.isError ? (
        <div className="mt-6 rounded-xl border border-hairline bg-card"><ErrorState title="Your accommodation portfolio could not be loaded" description={portfolio.error instanceof Error ? portfolio.error.message : undefined} onRetry={() => void portfolio.refetch()} /></div>
      ) : (
        <div className="mt-6 space-y-6">
          <section aria-label="Portfolio summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Accommodation branches" value={String(totals.branches)} />
            <StatCard label="Units across branches" value={String(totals.units)} />
            <StatCard label="Assigned staff" value={String(totals.staff)} />
            <StatCard label="Setup notes" value={String(totals.attention)} />
          </section>

          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.85fr)]">
            <section aria-labelledby="branch-list-title" className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div><h2 id="branch-list-title" className="font-display text-2xl text-ink">Your accommodation branches</h2><p className="mt-1 text-sm text-subtle">Each branch keeps its own operational records and staff access.</p></div>
                <span className="text-xs uppercase tracking-[.14em] text-text-muted">{rows.length} {rows.length === 1 ? "branch" : "branches"}</span>
              </div>
              {rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-hairline bg-card p-6"><h3 className="font-semibold text-ink">No active Accommodation branches</h3><p className="mt-1 text-sm text-subtle">Install Accommodation on a branch from Subscription & Business Units before managing its setup here.</p><Button className="mt-4" variant="outline" onClick={() => void navigate({ to: "/dashboard/subscription" })}>View business units <ArrowRight className="h-4 w-4" /></Button></div>
              ) : rows.map(({ property, setup, models }, rowIndex) => {
                const done = setup.steps.filter((step) => step.status === "DONE" || step.status === "DEFAULTED").length;
                const readiness = readinessQueries[rowIndex];
                return (
                  <article key={property.id} className="overflow-hidden rounded-xl border border-hairline bg-card shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-4 py-4 sm:px-5">
                      <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-text-muted">{property.status === "ACTIVE" ? "Active branch" : property.status}</p><h3 className="mt-1 truncate font-display text-xl text-ink">{property.name}</h3><p className="mt-1 text-xs text-subtle">{MODEL_SOURCE_LABEL[models.effective.source]} · {models.effective.active.map((model) => MODEL_LABEL[model]).join(", ")}</p></div>
                      <Button variant="outline" size="sm" onClick={() => setActiveBranchId(property.id)}>Branch model settings <Settings2 className="h-4 w-4" /></Button>
                    </div>
                    <div className="grid grid-cols-2 gap-px bg-hairline sm:grid-cols-4">
                      <MiniStat label="Units" value={setup.units.total} />
                      <MiniStat label="Room types" value={setup.roomTypes} />
                      <MiniStat label="Buildings" value={setup.buildings.active} />
                      <MiniStat label="Setup items" value={`${done}/${setup.steps.length}`} />
                    </div>
                    <div className="border-t border-hairline">
                      <p className="px-4 pt-3 text-[10px] font-semibold uppercase tracking-[.16em] text-text-muted sm:px-5">Models at this branch</p>
                      <ModelReadinessList models={readiness?.data?.models} isLoading={readiness?.isLoading} isError={readiness?.isError} onRetry={() => void readiness?.refetch()} />
                    </div>
                    <details className="border-t border-hairline px-4 py-3 sm:px-5">
                      <summary className="cursor-pointer text-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Configuration and readiness details</summary>
                      <div className="mt-3 space-y-3">
                        <div className="grid gap-2 sm:grid-cols-3">
                          <div className="rounded-md bg-surface-secondary p-3"><p className="text-[10px] uppercase tracking-[.13em] text-text-muted">Configuration</p><p className="mt-1 text-sm font-medium text-ink">{models.effective.source === "LEGACY_DEFAULT" ? "Legacy Hotel / Lodge default" : "Saved"}</p></div>
                          <div className="rounded-md bg-surface-secondary p-3"><p className="text-[10px] uppercase tracking-[.13em] text-text-muted">Enabled models</p><p className="mt-1 text-sm font-medium text-ink">{models.effective.active.length ? models.effective.active.map((model) => MODEL_LABEL[model]).join(", ") : "None"}</p></div>
                          <div className="rounded-md border border-gold/35 bg-gold-soft/50 p-3"><p className="text-[10px] uppercase tracking-[.13em] text-gold-dark">Ready to take bookings</p><p className="mt-1 text-sm font-semibold text-ink">{readiness?.data ? (anyModelReady(readiness.data.models) ? "Yes" : "Not yet") : readiness?.isError ? "Unavailable" : "Checking…"}</p><p className="mt-1 text-xs leading-4 text-subtle">Worked out by the server from this branch's units, prices and the operations built for each model.</p></div>
                        </div>
                        <div><p className="text-xs font-semibold uppercase tracking-[.13em] text-subtle">Setup checklist snapshot</p><ul className="mt-2 grid gap-2 sm:grid-cols-2">{setup.steps.map((step) => <li key={step.key} className="flex items-center justify-between gap-3 rounded-md border border-hairline bg-card px-3 py-2 text-xs"><span className="text-ink">{step.label}</span><span className="shrink-0 text-text-muted">{setupLabel(step.status)}</span></li>)}</ul></div>
                        {setup.warnings.length > 0 && <ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-subtle">{setup.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
                      </div>
                    </details>
                    <div className="flex flex-wrap items-center justify-between gap-3 bg-surface-secondary px-4 py-3 sm:px-5">
                      <p className="min-w-0 flex-1 text-xs leading-5 text-subtle">{setup.warnings.length ? setup.warnings[0] : "No setup notes from the current checklist."}</p>
                      <Button onClick={() => void enterBranch(property.id)}>Enter {property.name} <ArrowRight className="h-4 w-4" /></Button>
                    </div>
                  </article>
                );
              })}
            </section>

            <section aria-labelledby="organization-model-title">
              <Panel title="Organization model defaults">
                <p className="border-b border-hairline px-5 py-3 text-sm text-subtle">Applies to accommodation properties that have not saved their own settings.</p>
                <div className="mb-3 rounded-lg border border-gold/35 bg-gold-soft/60 p-3 text-xs leading-5 text-ink">Changing a default may affect every inheriting branch. Existing bookings and holds are checked by the server before a model can be turned off.</div>
                <div className="space-y-2">
                  {MODEL_ORDER.map((model) => {
                    const active = selectedModels.includes(model);
                    return <label key={model} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-hairline bg-card p-3 hover:border-border-strong"><Checkbox checked={active} onCheckedChange={(checked) => setSelectedModels((current) => checked ? [...current, model] : current.filter((item) => item !== model))} aria-label={`${MODEL_LABEL[model]} business default`} /><span className="text-sm font-medium text-ink">{MODEL_LABEL[model]}</span></label>;
                  })}
                </div>
                {portfolio.data && !sameModels(selectedModels, portfolio.data.organizationModels.effective.active) && <div className="mt-3 rounded-lg border border-hairline bg-surface-secondary p-3 text-xs leading-5 text-subtle"><p className="font-semibold text-ink">Impact preview</p><p className="mt-1">This default applies to {rows.filter((row) => row.models.effective.source !== "PROPERTY").length} branch(es) currently inheriting organization settings. Properties with their own settings and historical reservations remain unchanged.</p><p className="mt-1">Models turning off: {portfolio.data.organizationModels.effective.active.filter((model) => !selectedModels.includes(model)).map((model) => MODEL_LABEL[model]).join(", ") || "none"}.</p><p>Models turning on: {selectedModels.filter((model) => !portfolio.data!.organizationModels.effective.active.includes(model)).map((model) => MODEL_LABEL[model]).join(", ") || "none"}.</p></div>}
                {saveDefaults.isError && <p role="alert" className="mt-3 rounded-md border border-error/30 bg-error-bg p-3 text-sm text-error">{saveDefaults.error instanceof Error ? saveDefaults.error.message : "Could not save the business default."}</p>}
                <Button className="mt-4 w-full" disabled={saveDefaults.isPending || selectedModels.length === 0 || !portfolio.data || sameModels(selectedModels, portfolio.data.organizationModels.effective.active)} onClick={() => saveDefaults.mutate()}>{saveDefaults.isPending ? <><Loader2 className="h-4 w-4 animate-spin" /> Saving…</> : "Save business default"}</Button>
                <p className="mt-3 text-xs leading-5 text-text-muted">Current source: {MODEL_SOURCE_LABEL[portfolio.data?.organizationModels.effective.source ?? "LEGACY_DEFAULT"]}. Properties with their own settings remain on their saved configuration.</p>
              </Panel>
            </section>
          </div>
        </div>
      )}

      {activeBranch && <OperatingModelsSheet open onOpenChange={(open) => { if (!open) setActiveBranchId(null); }} propertyId={activeBranch.property.id} branchName={activeBranch.property.name} config={activeBranch.models} canSetOrgDefault />}
    </OpsShell>
  );
}

function MiniStat({ label, value }: { label: string; value: number | string }) {
  return <div className="bg-card px-3 py-3 sm:px-4"><p className="text-[10px] uppercase tracking-[.14em] text-text-muted">{label}</p><p className="mt-1 font-semibold tabular-nums text-ink">{value}</p></div>;
}
