import { useRef, useState, type ReactNode } from "react";
import { createFileRoute, redirect, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ArrowRight, Building2, Loader2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import {
  AttentionList,
  GuardedLink,
  useCanOpen,
  type AttentionItem,
} from "@/components/management/ManagementKit";
import { PageHeader } from "@/components/shared/PageHeader";
import { ErrorState } from "@/components/shared/ErrorState";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { BrassThread } from "@/components/accommodation/BrassThread";
import { ModelChip } from "@/components/accommodation/ModelChip";
import { SetupStepRow } from "@/components/accommodation/SetupStepRow";
import { OperatingModelsSheet } from "@/components/accommodation/OperatingModelsSheet";
import {
  LocationGuidePanel,
  RatesPanel,
  ReviewPanel,
  ServicesPanel,
  SetupSection,
} from "@/components/accommodation/SetupPanels";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useCapabilities } from "@/hooks/use-capabilities";
import { canPerform } from "@/lib/capabilities/actions";
import {
  accommodationKeys,
  getAccommodationModels,
  getAccommodationSetupStatus,
} from "@/lib/api/accommodation";
import { getMySubscription } from "@/lib/api/subscriptions";
import {
  MODEL_SOURCE_LABEL,
  checklistRows,
  readyCount,
  recommendedStructure,
  sortModels,
  threadFraction,
  type ChecklistRow,
} from "@/lib/accommodation-taxonomy";
import type { PropertySetupStatus } from "@/lib/api/types";
import { useNavForRole } from "@/lib/role-nav";

gsap.registerPlugin(useGSAP);

export const Route = createFileRoute("/dashboard/accommodation/setup")({
  beforeLoad: () => {
    throw redirect({ to: "/dashboard/owner/accommodation" });
  },
  head: () => ({
    meta: [{ title: "Accommodation Setup | Razzo Stay" }, { name: "robots", content: "noindex" }],
  }),
  component: AccommodationSetupPage,
});

// P2 UI-1 — Accommodation Setup (design plan S-2, with S-3/S-4/S-13/S-14/
// S-16 on the same page). A resumable checklist for ONE branch: every
// status, count and warning comes from GET /accommodation/setup-status;
// the page computes nothing it would then have to defend. Nothing here is
// mandatory — an existing hotel that never opens this page keeps working
// exactly as before (Hotel & Lodge by default).
//
// Access: the route registry requires `properties` + Accommodation active
// at the selected branch. Each row action checks its own capability
// (ACTIONS) and the server still enforces every call.

const SECTION = {
  location: "setup-location",
  rates: "setup-rates",
  services: "setup-services",
  review: "setup-review",
} as const;

function jumpTo(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  el.focus({ preventScroll: true });
}

function warningItems(warnings: string[]): AttentionItem[] {
  return warnings.map((text, i) => {
    const info =
      text.startsWith("No operating models configured") ||
      text.startsWith("Residential Rental is active");
    const roomTypes = text.includes("no room types exist");
    return {
      key: `w-${i}`,
      tone: info ? "info" : "warning",
      title: text,
      ...(roomTypes ? { to: "/dashboard/rooms", linkLabel: "Open Rooms" } : {}),
    };
  });
}

function AccommodationSetupPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const snapshot = useCapabilities();
  const canOpen = useCanOpen();
  const { filterPropertyId, properties, setSelectedPropertyId } = usePropertyContext();
  const explicitStructure = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown> | undefined)?.structure,
  });
  const pageRef = useRef<HTMLDivElement>(null);
  const [modelsOpen, setModelsOpen] = useState(false);

  const canConfigureModels = canPerform(snapshot, "accommodation.configureModels");
  const canSetOrgDefault = canPerform(snapshot, "accommodation.setOrgDefault");
  const canEditUnitTypes = canPerform(snapshot, "accommodation.manageUnitTypes");
  const canAddBranch = canPerform(snapshot, "branches.administer");

  // Setup is always for ONE branch (F12): with "All properties" selected
  // the page asks for a branch instead of guessing.
  const propertyId = filterPropertyId;
  const enabled = isReady && Boolean(propertyId);
  const status = useQuery({
    queryKey: accommodationKeys.setupStatus(propertyId ?? ""),
    queryFn: () => getAccommodationSetupStatus(propertyId!),
    enabled,
  });
  const models = useQuery({
    queryKey: accommodationKeys.models(propertyId ?? ""),
    queryFn: () => getAccommodationModels(propertyId!),
    enabled,
  });
  // Plan usage (branch limit) is shown to the Owner only — same read the
  // Owner portfolio already makes.
  const subscription = useQuery({
    queryKey: ["my-subscription"],
    queryFn: getMySubscription,
    enabled: isReady && canAddBranch,
  });

  const loaded = Boolean(status.data);
  // First-load stagger only (never on refetch): opacity + transform, first
  // 12 items, skipped with reduced motion.
  useGSAP(
    () => {
      if (!loaded || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const items = gsap.utils.toArray<HTMLElement>("[data-reveal]", pageRef.current).slice(0, 12);
      if (items.length > 0)
        gsap.from(items, {
          autoAlpha: 0,
          y: 12,
          duration: 0.45,
          stagger: 0.04,
          ease: "power2.out",
        });
    },
    { scope: pageRef, dependencies: [loaded] },
  );

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const branch = properties.find((p) => p.id === propertyId);
  const branchName = branch?.name ?? status.data?.propertyName ?? "this branch";

  return (
    <OpsShell
      brand="Hospitality"
      role={`Accommodation · ${user!.email}`}
      items={navItems}
      propertySwitcher
      breadcrumbs={[{ label: "Accommodation" }, { label: "Setup" }]}
    >
      <div ref={pageRef}>
        <PageHeader
          title="Accommodation Setup"
          subtitle={
            propertyId
              ? `Branch: ${branchName}. Every step is optional — the branch keeps working as it does today while you set it up.`
              : undefined
          }
        />

        {!propertyId ? (
          <ChooseBranch properties={properties} onChoose={setSelectedPropertyId} />
        ) : status.isLoading ? (
          <SetupSkeleton />
        ) : status.isError ? (
          <div className="mt-6 rounded-xl border border-hairline bg-card">
            <ErrorState
              title="Couldn't load this branch's setup"
              description={status.error instanceof Error ? status.error.message : undefined}
              onRetry={() => void status.refetch()}
            />
          </div>
        ) : !status.data ? (
          <div className="mt-6 rounded-xl border border-hairline bg-card">
            <ErrorState
              title="This branch isn't available"
              description="Select another branch from the switcher."
            />
          </div>
        ) : (
          <SetupContent
            status={status.data}
            branchCount={properties.length}
            explicitStructure={typeof explicitStructure === "string" ? explicitStructure : null}
            maxBranches={subscription.data?.plan.maxProperties ?? null}
            showPlanUsage={canAddBranch && Boolean(subscription.data)}
            canAddBranch={canAddBranch}
            canConfigureModels={canConfigureModels}
            canEditUnitTypes={canEditUnitTypes}
            modelsReady={Boolean(models.data)}
            onOpenModels={() => setModelsOpen(true)}
            staffPath={
              canOpen("/dashboard/staff")
                ? "/dashboard/staff"
                : canOpen("/dashboard/owner/staff")
                  ? "/dashboard/owner/staff"
                  : null
            }
            canOpenRooms={canOpen("/dashboard/rooms")}
          />
        )}
      </div>

      {propertyId && models.data && canConfigureModels && (
        <OperatingModelsSheet
          open={modelsOpen}
          onOpenChange={setModelsOpen}
          propertyId={propertyId}
          branchName={branchName}
          config={models.data}
          canSetOrgDefault={canSetOrgDefault}
        />
      )}
    </OpsShell>
  );
}

function ChooseBranch({
  properties,
  onChoose,
}: {
  properties: { id: string; name: string }[];
  onChoose: (id: string) => void;
}) {
  return (
    <div className="mt-6 rounded-xl border border-dashed border-hairline bg-card p-6 sm:p-8">
      <p className="text-sm font-medium text-ink">
        Accommodation is set up one branch at a time. Choose the branch to set up.
      </p>
      {properties.length === 0 ? (
        <p className="mt-2 text-sm text-subtle">No branch is available to your account.</p>
      ) : (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {properties.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onChoose(p.id)}
                className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border border-hairline bg-card px-4 py-3 text-left text-sm font-medium text-ink hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-primary" aria-hidden="true" /> {p.name}
                </span>
                <ArrowRight className="h-4 w-4 text-subtle" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SetupSkeleton() {
  return (
    <div className="mt-5 space-y-5" aria-busy="true" aria-label="Loading accommodation setup">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-xl" />
        ))}
      </div>
      <div className="rounded-xl border border-hairline bg-card p-5">
        {Array.from({ length: 9 }).map((_, i) => (
          <div key={i} className="flex gap-3.5 py-3">
            <Skeleton className="h-7 w-7 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-3 w-full max-w-md" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SetupContent({
  status,
  branchCount,
  explicitStructure,
  maxBranches,
  showPlanUsage,
  canAddBranch,
  canConfigureModels,
  canEditUnitTypes,
  modelsReady,
  onOpenModels,
  staffPath,
  canOpenRooms,
}: {
  status: PropertySetupStatus;
  branchCount: number;
  explicitStructure: string | null;
  maxBranches: number | null;
  showPlanUsage: boolean;
  canAddBranch: boolean;
  canConfigureModels: boolean;
  canEditUnitTypes: boolean;
  modelsReady: boolean;
  onOpenModels: () => void;
  staffPath: string | null;
  canOpenRooms: boolean;
}) {
  const rows = checklistRows(status.steps);
  const fraction = threadFraction(status.steps);
  const ready = readyCount(status.steps);
  const total = status.steps.length;
  const warnings = warningItems(status.warnings);
  const activeModels = sortModels(status.models.active);
  const small = "min-h-11 sm:min-h-9";

  const jump = (id: string, label: string) => (
    <Button type="button" variant="outline" size="sm" className={small} onClick={() => jumpTo(id)}>
      {label}
    </Button>
  );

  const rowContent = (row: ChecklistRow): { detail?: ReactNode; action?: ReactNode } => {
    switch (row.id) {
      case "operating_models":
        return {
          detail: (
            <span className="flex flex-wrap items-center gap-1.5">
              {activeModels.map((m) => (
                <ModelChip key={m} model={m} active short />
              ))}
              <span className="text-xs text-subtle">
                {MODEL_SOURCE_LABEL[status.models.source]}
              </span>
            </span>
          ),
          action:
            canConfigureModels && modelsReady ? (
              <Button type="button" size="sm" className={small} onClick={onOpenModels}>
                {status.models.source === "LEGACY_DEFAULT" ? "Choose models" : "Change models"}
              </Button>
            ) : !canConfigureModels ? (
              <span className="text-[13px] text-subtle">
                Ask a manager who can configure operating models to change these.
              </span>
            ) : undefined,
        };
      case "location_guide":
        return { action: jump(SECTION.location, "Branch or building?") };
      case "location_structure":
        return {
          detail: `${status.buildings.active} active ${status.buildings.active === 1 ? "building" : "buildings"}`,
          action: (
            <GuardedLink to="/dashboard/accommodation/buildings">
              Manage buildings <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </GuardedLink>
          ),
        };
      case "units":
        return {
          detail:
            status.units.total === 0
              ? "No units yet."
              : `${status.units.total} ${status.units.total === 1 ? "unit" : "units"}, ${status.units.sellable} sellable`,
          action: canOpenRooms ? (
            <GuardedLink
              to="/dashboard/rooms"
              className={`inline-flex items-center gap-1 rounded-md border border-hairline bg-card px-3 text-xs font-semibold text-primary hover:bg-surface-subtle ${small}`}
            >
              Open accommodation units <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </GuardedLink>
          ) : undefined,
        };
      case "offerings":
        return {
          detail:
            status.units.withoutEligibleModel > 0
              ? `${status.units.withoutEligibleModel} sellable ${status.units.withoutEligibleModel === 1 ? "unit has" : "units have"} no offering.`
              : undefined,
          action: canOpenRooms ? (
            <GuardedLink to="/dashboard/rooms" className={`inline-flex items-center gap-1 rounded-md border border-hairline bg-card px-3 text-xs font-semibold text-primary hover:bg-surface-subtle ${small}`}>
              Configure unit offerings <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </GuardedLink>
          ) : <span className="text-[13px] text-subtle">Ask a branch manager with inventory access to configure unit offerings.</span>,
        };
      case "rates":
        return { action: jump(SECTION.rates, "See prices") };
      case "operational_services":
        return { action: jump(SECTION.services, "What's coming") };
      case "staff":
        return {
          detail: `${status.staffAssigned} ${status.staffAssigned === 1 ? "person" : "people"} assigned to this branch`,
          action: staffPath ? (
            <GuardedLink
              to={staffPath}
              className={`inline-flex items-center gap-1 rounded-md border border-hairline bg-card px-3 text-xs font-semibold text-primary hover:bg-surface-subtle ${small}`}
            >
              Manage staff <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </GuardedLink>
          ) : undefined,
        };
      case "review":
        return { action: jump(SECTION.review, "See summary") };
    }
  };

  return (
    <>
      <section className="mt-5 grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Summary">
        <StatCard label="Units" value={String(status.units.total)} />
        <StatCard label="Sellable" value={String(status.units.sellable)} />
        <StatCard
          label="Without an offering"
          value={String(status.units.withoutEligibleModel)}
          tone={status.units.withoutEligibleModel > 0 ? "primary" : "default"}
        />
        <StatCard
          label="Buildings"
          value={String(status.buildings.active)}
          sub={status.buildings.inactive > 0 ? `${status.buildings.inactive} inactive` : undefined}
        />
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Panel
          title="Setup checklist"
          action={
            <span className="text-xs font-semibold tabular-nums text-subtle" aria-hidden="true">
              {ready}/{total} ready
            </span>
          }
        >
          <p className="sr-only" aria-live="polite">
            {ready} of {total} setup steps ready.
          </p>
          <div className="relative">
            <BrassThread
              fraction={fraction}
              className="absolute bottom-9 left-[29px] top-9 sm:left-[33px]"
            />
            <ol className="relative">
              {rows.map((row) => {
                const { detail, action } = rowContent(row);
                return (
                  <SetupStepRow
                    key={row.id}
                    number={row.number}
                    title={row.title}
                    description={row.description}
                    status={row.status}
                    detail={detail}
                    action={action}
                  />
                );
              })}
            </ol>
          </div>
        </Panel>

        <div className={warnings.length > 0 ? "order-first lg:order-none" : undefined} data-reveal>
          <Panel title={`Needs attention${warnings.length > 0 ? ` · ${warnings.length}` : ""}`}>
            <AttentionList items={warnings} emptyText="Nothing needs attention at this branch." />
          </Panel>
        </div>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <SetupSection id={SECTION.location}>
          <LocationGuidePanel
            recommended={recommendedStructure({
              explicit: explicitStructure,
              branchCount,
              activeBuildings: status.buildings.active,
            })}
            branchCount={branchCount}
            maxBranches={maxBranches}
            showPlanUsage={showPlanUsage}
            canAddBranch={canAddBranch}
          />
        </SetupSection>
        <SetupSection id={SECTION.rates}>
          <RatesPanel
            propertyId={status.propertyId}
            canEditUnitTypes={canEditUnitTypes}
            residentialActive={activeModels.includes("RESIDENTIAL_RENTAL")}
          />
        </SetupSection>
        <SetupSection id={SECTION.services}>
          <ServicesPanel />
        </SetupSection>
        <SetupSection id={SECTION.review}>
          <ReviewPanel status={status} />
        </SetupSection>
      </div>
    </>
  );
}
