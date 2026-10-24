import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, BedDouble, Building2, ClipboardCheck, Loader2, Wrench } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { useCapabilities, useRouteAccess } from "@/hooks/use-capabilities";
import { can } from "@/lib/capabilities/model";
import { accommodationKeys, getAccommodationModels, getModelReadiness, listBuildings } from "@/lib/api/accommodation";
import { ModelReadinessList } from "@/components/accommodation/ModelReadinessList";
import { listRooms } from "@/lib/api/tenants";
import { MODEL_LABEL, MODEL_SHORT_LABEL } from "@/lib/accommodation-taxonomy";
import type { AccommodationOperatingModel, Room } from "@/lib/api/types";
import type { ReactNode } from "react";

const MODEL_PATH: Record<AccommodationOperatingModel, string> = {
  HOTEL_LODGE: "/dashboard/accommodation/hotel",
  SHORT_STAY_RENTAL: "/dashboard/accommodation/short-stay",
  SERVICED_APARTMENT: "/dashboard/accommodation/serviced-apartment",
  EXTENDED_STAY: "/dashboard/accommodation/extended-stay",
  RESIDENTIAL_RENTAL: "/dashboard/accommodation/residential",
};

export function AccommodationWorkspace({ model }: { model?: AccommodationOperatingModel }) {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { properties, filterPropertyId, isLoading: propertyLoading, setSelectedPropertyId } = usePropertyContext();
  const property = properties.find((p) => p.id === filterPropertyId);
  const selected = useQuery({
    queryKey: accommodationKeys.models(filterPropertyId ?? ""),
    queryFn: () => getAccommodationModels(filterPropertyId!),
    enabled: isReady && Boolean(filterPropertyId),
  });
  const rooms = useQuery({
    queryKey: ["rooms", filterPropertyId],
    queryFn: () => listRooms(filterPropertyId),
    enabled: isReady && Boolean(filterPropertyId),
  });
  const buildings = useQuery({
    queryKey: accommodationKeys.buildings(filterPropertyId ?? ""),
    queryFn: () => listBuildings(filterPropertyId!),
    enabled: isReady && Boolean(filterPropertyId),
  });

  // UX-2 — which stage each enabled model has really reached here. The endpoint needs the properties
  // capability (same as setup-status), so only ask for it when the user holds it.
  const capabilities = useCapabilities();
  const canSeeReadiness = can(capabilities, "properties");
  const readiness = useQuery({
    queryKey: accommodationKeys.readiness(filterPropertyId ?? ""),
    queryFn: () => getModelReadiness(filterPropertyId!),
    enabled: isReady && Boolean(filterPropertyId) && canSeeReadiness,
  });

  const activeModels = selected.data?.effective.active ?? [];
  const isModelActive = !model || activeModels.includes(model);
  const roomRoute = useRouteAccess("/dashboard/accommodation/units");
  const buildingsRoute = useRouteAccess("/dashboard/accommodation/buildings");
  const housekeepingRoute = useRouteAccess("/dashboard/housekeeping");
  const maintenanceRoute = useRouteAccess("/dashboard/maintenance");
  const reservationsRoute = useRouteAccess("/dashboard/reservations");
  const frontdeskRoute = useRouteAccess("/dashboard/frontdesk");
  const conciergeRoute = useRouteAccess("/dashboard/concierge");
  const guestsRoute = useRouteAccess("/dashboard/guests");
  const guestRequestsRoute = useRouteAccess("/dashboard/guest-requests");
  const invoicesRoute = useRouteAccess("/dashboard/invoices");
  const paymentsRoute = useRouteAccess("/dashboard/payments");
  const reportsRoute = useRouteAccess("/dashboard/accommodation/reports");
  const hotelModelRoute = useRouteAccess("/dashboard/accommodation/hotel");
  const shortStayRoute = useRouteAccess("/dashboard/accommodation/short-stay");
  const servicedApartmentRoute = useRouteAccess("/dashboard/accommodation/serviced-apartment");
  const extendedStayRoute = useRouteAccess("/dashboard/accommodation/extended-stay");
  const residentialRoute = useRouteAccess("/dashboard/accommodation/residential");
  const canOpenModel: Record<AccommodationOperatingModel, boolean> = {
    HOTEL_LODGE: hotelModelRoute.state === "allowed",
    SHORT_STAY_RENTAL: shortStayRoute.state === "allowed",
    SERVICED_APARTMENT: servicedApartmentRoute.state === "allowed",
    EXTENDED_STAY: extendedStayRoute.state === "allowed",
    RESIDENTIAL_RENTAL: residentialRoute.state === "allowed",
  };
  const hotelOperational = model === "HOTEL_LODGE" || (!model && activeModels.includes("HOTEL_LODGE"));

  if (isLoading || !isReady || propertyLoading) {
    return <div className="grid min-h-64 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-subtle" aria-label="Loading accommodation workspace" /></div>;
  }
  if (!user) return null;

  return (
    <OpsShell brand="Accommodation" role={`Branch operations · ${user.email}`} items={navItems} propertySwitcher breadcrumbs={[{ label: "Accommodation" }, ...(model ? [{ label: MODEL_SHORT_LABEL[model] }] : [])]}>
      {!filterPropertyId ? (
        <Panel title="Choose a branch">
          <div className="p-5 text-sm text-subtle">
            <p>Accommodation operations are isolated to one branch at a time. Select a branch in the header, then open its workspace.</p>
            <div className="mt-4 flex flex-wrap gap-2">{properties.map((p) => <Button key={p.id} variant="outline" onClick={() => setSelectedPropertyId(p.id)}>{p.name}</Button>)}</div>
          </div>
        </Panel>
      ) : selected.isLoading ? (
        <div className="grid min-h-64 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-subtle" aria-label="Loading branch models" /></div>
      ) : selected.isError ? (
        <Panel title="Accommodation unavailable"><div className="p-5"><p className="text-sm text-destructive">We could not load this branch’s Accommodation configuration.</p><Button className="mt-3" variant="outline" onClick={() => void selected.refetch()}>Try again</Button></div></Panel>
      ) : model && !isModelActive ? (
        <Panel title="Workspace not enabled"><div className="p-5"><p className="text-sm text-subtle">{MODEL_LABEL[model]} is not active for {property?.name ?? "this branch"}. Choose an enabled workspace below.</p><Link to="/dashboard/accommodation" className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-primary">Accommodation Overview <ArrowRight className="h-4 w-4" /></Link></div></Panel>
      ) : model && model !== "HOTEL_LODGE" ? (
        <PendingModelWorkspace model={model} propertyName={property?.name ?? "Branch"} activeModels={activeModels} units={rooms.data} />
      ) : (
        <>
          <PageHeader title={model ? "Hotel / Lodge" : "Accommodation Overview"} subtitle={model ? `Hotel operations at ${property?.name ?? "this branch"}.` : `Branch-level Accommodation operations for ${property?.name ?? "this branch"}.`} />
          <section aria-label="Accommodation model workspaces" className="mt-5 rounded-xl border border-hairline bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold text-ink">Operating models</h2><p className="mt-1 text-xs text-subtle">Enabled models for this branch. Choosing one changes the workspace, not your permissions.</p></div><span className="rounded-full bg-primary-soft px-3 py-1 text-xs text-primary">{selected.data?.effective.source === "PROPERTY" ? "This property only" : selected.data?.effective.source === "TENANT_DEFAULT" ? "Business default" : "Hotel compatibility default"}</span></div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link to="/dashboard/accommodation" className={`rounded-md border px-3 py-2 text-sm ${!model ? "border-primary bg-primary-soft text-primary" : "border-hairline hover:border-primary/50"}`}>Overview</Link>
              {activeModels.filter((active) => canOpenModel[active]).map((active) => <Link key={active} to={MODEL_PATH[active]} className={`rounded-md border px-3 py-2 text-sm ${model === active ? "border-primary bg-primary-soft text-primary" : "border-hairline hover:border-primary/50"}`}>{MODEL_SHORT_LABEL[active]}{active !== "HOTEL_LODGE" && <span className="ml-2 text-[10px] text-subtle">Setup / inventory</span>}</Link>)}
            </div>
            {canSeeReadiness && (
              <div className="-mx-4 mt-4 border-t border-hairline sm:-mx-5">
                <p className="px-4 pt-3 text-[10px] font-semibold uppercase tracking-[.16em] text-text-muted sm:px-5">What is ready to run</p>
                <ModelReadinessList models={readiness.data?.models} isLoading={readiness.isLoading} isError={readiness.isError} onRetry={() => void readiness.refetch()} />
              </div>
            )}
          </section>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Physical units" value={rooms.data ? String(new Set(rooms.data.map((room) => room.id)).size) : rooms.isError ? "Unavailable" : "—"} />
            <StatCard label="Buildings" value={buildings.data ? String(buildings.data.length) : buildings.isError ? "Unavailable" : "—"} />
            <StatCard label="Current occupancy" value="Not available yet" />
            <StatCard label="Arrivals & departures" value="Not available yet" />
          </div>
          {(rooms.isError || buildings.isError) && <p role="status" className="mt-3 flex items-center gap-2 text-xs text-destructive"><AlertCircle className="h-4 w-4" />Some branch summaries could not be loaded. Retry the affected section below.</p>}

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <Panel title="Shared accommodation inventory" action={<Link to="/dashboard/accommodation/units" className="text-sm font-medium text-primary">Open units <ArrowRight className="ml-1 inline h-4 w-4" /></Link>}>
              <div className="p-5"><p className="text-sm text-subtle">One branch inventory is shared across all enabled models. A unit eligible for multiple models is still counted once.</p><div className="mt-4 flex flex-wrap gap-2"><QuickLink to="/dashboard/accommodation/units" icon={<BedDouble className="h-4 w-4" />} label="Accommodation Units" allowed={roomRoute.state === "allowed"} /><QuickLink to="/dashboard/accommodation/buildings" icon={<Building2 className="h-4 w-4" />} label="Buildings & locations" allowed={buildingsRoute.state === "allowed"} /></div>{rooms.isError && <Button className="mt-4" variant="outline" size="sm" onClick={() => void rooms.refetch()}>Retry units</Button>}{buildings.isError && <Button className="ml-2 mt-4" variant="outline" size="sm" onClick={() => void buildings.refetch()}>Retry buildings</Button>}</div>
            </Panel>
            <Panel title="Hotel operations">
              <div className="grid gap-2 p-5 sm:grid-cols-2">{hotelOperational && <><QuickLink to="/dashboard/frontdesk" icon={<ClipboardCheck className="h-4 w-4" />} label="Front Desk" allowed={frontdeskRoute.state === "allowed"} /><QuickLink to="/dashboard/reservations" icon={<ClipboardCheck className="h-4 w-4" />} label="Reservations" allowed={reservationsRoute.state === "allowed"} /><QuickLink to="/dashboard/housekeeping" icon={<ClipboardCheck className="h-4 w-4" />} label="Housekeeping" allowed={housekeepingRoute.state === "allowed"} /><QuickLink to="/dashboard/maintenance" icon={<Wrench className="h-4 w-4" />} label="Maintenance" allowed={maintenanceRoute.state === "allowed"} /><QuickLink to="/dashboard/concierge" icon={<ClipboardCheck className="h-4 w-4" />} label="Guest services" allowed={conciergeRoute.state === "allowed"} /><QuickLink to="/dashboard/guests" icon={<ClipboardCheck className="h-4 w-4" />} label="Guests" allowed={guestsRoute.state === "allowed"} /><QuickLink to="/dashboard/guest-requests" icon={<ClipboardCheck className="h-4 w-4" />} label="Guest requests" allowed={guestRequestsRoute.state === "allowed"} /><QuickLink to="/dashboard/invoices" icon={<ClipboardCheck className="h-4 w-4" />} label="Folios & invoices" allowed={invoicesRoute.state === "allowed"} /><QuickLink to="/dashboard/payments" icon={<ClipboardCheck className="h-4 w-4" />} label="Payments" allowed={paymentsRoute.state === "allowed"} /><QuickLink to="/dashboard/accommodation/reports" icon={<ClipboardCheck className="h-4 w-4" />} label="Reports" allowed={reportsRoute.state === "allowed"} /></>}{!hotelOperational && <p className="text-sm text-subtle">No Hotel / Lodge model is active at this branch.</p>}</div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}

type QuickLinkPath = "/dashboard/accommodation/units" | "/dashboard/accommodation/buildings" | "/dashboard/frontdesk" | "/dashboard/reservations" | "/dashboard/housekeeping" | "/dashboard/maintenance" | "/dashboard/concierge" | "/dashboard/guests" | "/dashboard/guest-requests" | "/dashboard/invoices" | "/dashboard/payments" | "/dashboard/accommodation/reports";

function QuickLink({ to, icon, label, allowed = true }: { to: QuickLinkPath; icon: ReactNode; label: string; allowed?: boolean }) {
  if (!allowed) return null;
  return <Link to={to} className="flex min-h-11 items-center gap-2 rounded-md border border-hairline px-3 text-sm hover:border-primary/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">{icon}{label}<ArrowRight className="ml-auto h-3.5 w-3.5" /></Link>;
}

function PendingModelWorkspace({ model, propertyName, activeModels, units }: { model: AccommodationOperatingModel; propertyName: string; activeModels: AccommodationOperatingModel[]; units?: Room[] }) {
  const title: Record<AccommodationOperatingModel, string> = { HOTEL_LODGE: "Hotel / Lodge", SHORT_STAY_RENTAL: "Short-Stay Rental", SERVICED_APARTMENT: "Serviced Apartment", EXTENDED_STAY: "Extended Stay", RESIDENTIAL_RENTAL: "Residential Rental" };
  const workflows: Record<Exclude<AccommodationOperatingModel, "HOTEL_LODGE">, { inventory: string; pending: string[]; guidance: string }> = {
    SHORT_STAY_RENTAL: { inventory: "Rental units", pending: ["Booking attribution and availability confirmation", "Arrival handoff and guest access workflow", "Turnover planning and cleaning assignment", "OTA confirmation and conflict resolution"], guidance: "Use shared units to prepare houses and apartments. A short-stay booking cannot be created or confirmed from this workspace yet." },
    SERVICED_APARTMENT: { inventory: "Serviced apartment units", pending: ["Service packages and included services", "Scheduled housekeeping cadence", "Stay extension requests", "Interim service charges"], guidance: "Apartment inventory is shared with the other Accommodation models. Service schedules and guest charge posting are not available yet." },
    EXTENDED_STAY: { inventory: "Extended-stay eligible units", pending: ["Duration-aware pricing and stay terms", "Expiry and extension workflow", "Scheduled service cadence", "Interim statements and billing"], guidance: "Long-duration hospitality stays remain guest reservations. Pricing, extensions, and interim billing are not available yet." },
    RESIDENTIAL_RENTAL: { inventory: "Units that can be let as residential rentals", pending: ["Tenant and lease records", "Rent schedules, receipts, and arrears", "Deposit liability and reconciliation", "Renewal, notice, move-in, and move-out"], guidance: "This workspace is limited to shared physical inventory. Do not use hotel reservations or guest bills as a residential tenancy or rent ledger." },
  };
  const workflow = workflows[model as Exclude<AccommodationOperatingModel, "HOTEL_LODGE">];
  const eligibleUnitCount = new Set((units ?? []).filter((unit) => unit.eligibleModels?.includes(model)).map((unit) => unit.id)).size;
  return <>
    <PageHeader title={title[model]} subtitle={`${propertyName} · configured model workspace`} />
    <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,.8fr)]">
      <section className="rounded-xl border border-hairline bg-card p-5 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">Shared inventory</p>
        <h2 className="mt-2 text-lg font-semibold text-ink">{workflow.inventory}</h2>
        <p className="mt-2 text-sm text-subtle">{units ? `${eligibleUnitCount} unique physical unit${eligibleUnitCount === 1 ? "" : "s"} currently eligible for this model.` : "Unit eligibility is unavailable until the branch inventory loads."} A unit that serves multiple models is counted once.</p>
        <p className="mt-3 text-sm leading-6 text-subtle">{workflow.guidance}</p>
        <div className="mt-5 flex flex-wrap gap-2"><Link to="/dashboard/accommodation/units" className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">Manage shared units <ArrowRight className="h-4 w-4" /></Link><Link to="/dashboard/accommodation/buildings" className="inline-flex min-h-11 items-center rounded-md border border-hairline px-4 text-sm">Buildings & locations</Link></div>
      </section>
      <section className="rounded-xl border border-hairline bg-card p-5 sm:p-6" aria-label="Pending model workflows">
        <p className="text-xs font-semibold uppercase tracking-wide text-gold-dark">Not operational yet</p>
        <h2 className="mt-2 text-lg font-semibold text-ink">Workflow readiness</h2>
        <ul className="mt-4 space-y-3">{workflow.pending.map((item) => <li key={item} className="flex items-start gap-3 text-sm text-subtle"><span aria-hidden="true" className="mt-1 h-2 w-2 shrink-0 rounded-full bg-gold" />{item}<span className="sr-only"> — pending</span></li>)}</ul>
        <p className="mt-4 border-t border-hairline pt-4 text-xs text-subtle">These missing workflows have no transaction controls on this page. Shared inventory setup remains available.</p>
      </section>
    </div>
    <section aria-label="Enabled accommodation models" className="mt-5 rounded-xl border border-hairline bg-card p-4"><h2 className="font-semibold">Enabled at this branch</h2><p className="mt-2 text-sm text-subtle">{activeModels.map((m) => MODEL_SHORT_LABEL[m]).join(" · ") || "No models"}</p></section>
  </>;
}

export { MODEL_PATH };
