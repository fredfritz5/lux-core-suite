import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Building2, CheckCircle2, Pencil } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { GuardedLink } from "@/components/management/ManagementKit";
import { ModelChip } from "@/components/accommodation/ModelChip";
import { PendingFeatureCard } from "@/components/accommodation/PendingFeatureCard";
import { RoomTypeFormDialog } from "@/components/rooms/RoomTypeFormDialog";
import { ErrorState } from "@/components/shared/ErrorState";
import { PanelSpinner } from "@/components/shared/LoadingState";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import { currency } from "@/lib/format";
import { listRoomTypes } from "@/lib/api/tenants";
import {
  LOCATION_STRUCTURES,
  MODEL_SOURCE_LABEL,
  UNIT_KIND_LABEL,
  UNIT_KIND_PLURAL,
  sortModels,
  stepsToDo,
  type LocationStructure,
} from "@/lib/accommodation-taxonomy";
import type {
  AccommodationOperatingModel,
  AccommodationUnitKind,
  PropertySetupStatus,
} from "@/lib/api/types";

// Each panel is a jump target from its checklist row (id + tabIndex so
// focus moves with the scroll for keyboard and screen-reader users).
export function SetupSection({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div
      id={id}
      tabIndex={-1}
      data-reveal
      className="scroll-mt-24 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </div>
  );
}

// ------------------------------------------------------------- S-4 guide

const STRUCTURE_COPY: Record<LocationStructure, { title: string; hint: string }> = {
  ONE_SITE: { title: "One building or compound", hint: "One place, maybe with several blocks." },
  SEVERAL_BUILDINGS_ONE_TEAM: {
    title: "Several buildings, one team",
    hint: "Flats or homes at different addresses, run by the same staff. Still one branch.",
  },
  SEPARATE_LOCATIONS: {
    title: "Separate locations with their own staff",
    hint: "Each location becomes its own branch.",
  },
};

// S-4 — makes "branch vs building" understandable and points to the right
// next step. Read-only: the radio only highlights a recommendation and is
// never saved (there is nothing to save it to — F5).
export function LocationGuidePanel({
  recommended,
  branchCount,
  maxBranches,
  showPlanUsage,
  canAddBranch,
}: {
  recommended: LocationStructure;
  branchCount: number;
  maxBranches: number | null;
  // Plan usage is an organization-level fact; shown to the Owner only.
  showPlanUsage: boolean;
  canAddBranch: boolean;
}) {
  const [choice, setChoice] = useState<LocationStructure>(recommended);
  const usage =
    showPlanUsage && maxBranches !== null
      ? ` (you use ${branchCount} of ${maxBranches})`
      : showPlanUsage && maxBranches === null && branchCount > 0
        ? ` (you use ${branchCount}; your plan has no fixed limit)`
        : "";

  const nextStep = (s: LocationStructure): ReactNode => {
    if (s === "SEPARATE_LOCATIONS") {
      return canAddBranch ? (
        <GuardedLink to="/dashboard/properties">
          Add a branch <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </GuardedLink>
      ) : (
        <span className="text-[13px] text-subtle">
          Ask the owner to add a branch for each location.
        </span>
      );
    }
    return (
      <span className="text-[13px] text-subtle">
        {s === "ONE_SITE"
          ? "Add blocks if you want them (optional)."
          : "Add one building per address."}{" "}
        <GuardedLink to="/dashboard/accommodation/buildings">
          Manage buildings <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </GuardedLink>{" "}
        Units still work without a building.
      </span>
    );
  };

  return (
    <Panel title="Where are your places?">
      <div className="space-y-4 p-4 sm:p-5">
        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-hairline bg-surface-secondary p-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink">
              Branch
            </dt>
            <dd className="mt-1 text-[13px] leading-5 text-ink">
              A business location with its own team. Counts toward your plan{usage}.
            </dd>
          </div>
          <div className="rounded-lg border border-hairline bg-surface-secondary p-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.16em] text-ink">
              Building
            </dt>
            <dd className="mt-1 text-[13px] leading-5 text-ink">
              An address or block inside a branch. Add as many as you need — buildings don't count
              toward your plan.
            </dd>
          </div>
        </dl>

        <fieldset>
          <legend className="text-[13px] font-medium text-ink">Which sounds like you?</legend>
          <RadioGroup
            value={choice}
            onValueChange={(v) => setChoice(v as LocationStructure)}
            className="mt-2 gap-2"
          >
            {LOCATION_STRUCTURES.map((s) => (
              <label
                key={s}
                htmlFor={`structure-${s}`}
                className={cn(
                  "flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border bg-card px-3 py-2.5",
                  choice === s
                    ? "border-primary bg-primary-wash"
                    : "border-hairline hover:border-border-strong",
                )}
              >
                <RadioGroupItem id={`structure-${s}`} value={s} className="mt-0.5" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink">
                    {STRUCTURE_COPY[s].title}
                    {s === recommended && (
                      <span className="ml-2 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-semibold text-primary">
                        Suggested
                      </span>
                    )}
                  </span>
                  <span className="block text-[13px] text-subtle">{STRUCTURE_COPY[s].hint}</span>
                  {choice === s && <span className="mt-1.5 block">{nextStep(s)}</span>}
                </span>
              </label>
            ))}
          </RadioGroup>
          <p className="mt-2 text-xs text-subtle">
            This only shows the suggested next step; nothing is saved.
          </p>
        </fieldset>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------- S-13 rates

// S-13 — what works today (base nightly price of each unit type) and what
// arrives later, with no inputs the backend would ignore.
export function RatesPanel({
  propertyId,
  canEditUnitTypes,
  residentialActive,
}: {
  propertyId: string;
  canEditUnitTypes: boolean;
  residentialActive: boolean;
}) {
  // Same key the Rooms page and RoomTypeFormDialog use, so an edit here
  // refreshes there too.
  const roomTypes = useQuery({
    queryKey: ["room-types", propertyId],
    queryFn: () => listRoomTypes(propertyId),
  });
  const rows = roomTypes.data ?? [];

  return (
    <Panel title="Rates & rental terms">
      <div className="space-y-4 p-4 sm:p-5">
        <p className="text-[13px] leading-5 text-ink">
          Guests are charged the base price of the unit type for each night.
        </p>
        {roomTypes.isLoading ? (
          <PanelSpinner className="h-20" />
        ) : roomTypes.isError ? (
          <ErrorState
            title="Couldn't load unit types"
            description={roomTypes.error instanceof Error ? roomTypes.error.message : undefined}
            onRetry={() => void roomTypes.refetch()}
          />
        ) : rows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-hairline p-4 text-[13px] text-ink">
            No unit types yet. A unit type (e.g. "Standard Room" or "Two-bedroom Apartment") holds
            the base nightly price and capacity.{" "}
            {canEditUnitTypes ? (
              <GuardedLink to="/dashboard/rooms">
                Create one on the Rooms page <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </GuardedLink>
            ) : (
              <span className="text-subtle">Ask a manager who can manage branches to add one.</span>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-hairline rounded-lg border border-hairline bg-card">
            {rows.map((t) => (
              <li key={t.id} className="flex min-h-12 items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-ink">{t.name}</div>
                  <div className="text-xs tabular-nums text-subtle">
                    {currency(t.basePrice)} / night
                  </div>
                </div>
                {canEditUnitTypes && (
                  <RoomTypeFormDialog
                    propertyId={propertyId}
                    existing={t}
                    trigger={
                      <button
                        type="button"
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-hairline px-3 text-xs font-semibold text-primary hover:bg-surface-subtle"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit price
                      </button>
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        <PendingFeatureCard title="Prices by season and stay length">
          Weekly and monthly prices, seasons, cleaning fees and deposits arrive in a later update.
          Base prices from your unit types apply until then.
        </PendingFeatureCard>
        {residentialActive && (
          <PendingFeatureCard title="Rental terms">
            Rent, due day, deposits and notice periods arrive with tenancy management.
          </PendingFeatureCard>
        )}
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------- S-14 services

export function ServicesPanel() {
  return (
    <Panel title="Operational services">
      <div className="p-4 sm:p-5">
        <PendingFeatureCard
          title="Cleaning schedules, turnovers and self check-in"
          footer={
            <GuardedLink to="/dashboard/housekeeping">
              Open Housekeeping <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </GuardedLink>
          }
        >
          Housekeeping schedules for serviced and extended stays, turnover cleaning and self
          check-in arrive in a later update. Your housekeeping board keeps working as today.
        </PendingFeatureCard>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------- S-16 review

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.16em] text-subtle">{label}</dt>
      <dd className="mt-1 text-sm text-ink">{children}</dd>
    </div>
  );
}

// S-16 — read-only readiness straight from setup-status. There is no
// "Activate" button (F8, D-03): models are live as soon as step 1 saves.
export function ReviewPanel({ status }: { status: PropertySetupStatus }) {
  const review = status.steps.find((s) => s.key === "review");
  const ready = review?.status === "DONE";
  const todo = stepsToDo(status.steps);
  const kinds = Object.entries(status.units.byKind).filter(([, n]) => (n ?? 0) > 0) as [
    AccommodationUnitKind,
    number,
  ][];
  const eligible = sortModels(
    Object.keys(status.units.eligibleByModel) as AccommodationOperatingModel[],
  );

  return (
    <Panel title="Review">
      <div className="space-y-4 p-4 sm:p-5">
        <div
          className={cn(
            "flex items-center gap-2.5 rounded-lg border p-3 text-sm font-semibold",
            ready
              ? "border-success/25 bg-success-bg text-success"
              : "border-hairline bg-gold-soft text-ink",
          )}
        >
          {ready ? (
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Building2 className="h-4 w-4" aria-hidden="true" />
          )}
          {ready
            ? "Ready — this branch's accommodation setup is complete."
            : `${todo} ${todo === 1 ? "step" : "steps"} to do.`}
        </div>
        <p className="text-[13px] leading-5 text-subtle">
          There's nothing to activate here: operating models are turned on the moment you save them
          in step 1, and every other step takes effect as you make it.
        </p>
        <dl className="grid gap-4 sm:grid-cols-2">
          <Fact label="Operating models">
            <span className="flex flex-wrap gap-1.5">
              {sortModels(status.models.active).map((m) => (
                <ModelChip key={m} model={m} active short />
              ))}
            </span>
            <span className="mt-1 block text-xs text-subtle">
              {MODEL_SOURCE_LABEL[status.models.source]}
            </span>
          </Fact>
          <Fact label="Buildings">
            {status.buildings.active} active
            {status.buildings.inactive > 0 ? ` · ${status.buildings.inactive} inactive` : ""}
          </Fact>
          <Fact label="Units">
            {status.units.total === 0 ? (
              "None yet"
            ) : (
              <>
                {status.units.total} total · {status.units.sellable} sellable
                {kinds.length > 0 && (
                  <span className="mt-0.5 block text-xs text-subtle">
                    {kinds
                      .map(
                        ([k, n]) =>
                          `${n} ${n === 1 ? UNIT_KIND_LABEL[k].toLowerCase() : UNIT_KIND_PLURAL[k].toLowerCase()}`,
                      )
                      .join(" · ")}
                  </span>
                )}
                <span className="mt-0.5 block text-xs text-subtle">
                  {status.units.inBuildings} in a building · {status.units.compositeParents}{" "}
                  combined
                </span>
              </>
            )}
          </Fact>
          <Fact label="Units offered per model">
            {eligible.length === 0 ? (
              "None yet"
            ) : (
              <span className="flex flex-wrap gap-1.5">
                {eligible.map((m) => (
                  <ModelChip
                    key={m}
                    model={m}
                    short
                    note={String(status.units.eligibleByModel[m] ?? 0)}
                  />
                ))}
              </span>
            )}
            {status.units.withoutEligibleModel > 0 && (
              <span className="mt-1 block text-xs text-ink">
                {status.units.withoutEligibleModel} sellable without an offering
              </span>
            )}
          </Fact>
          <Fact label="Unit types">{status.roomTypes}</Fact>
          <Fact label="Staff assigned">{status.staffAssigned}</Fact>
        </dl>
      </div>
    </Panel>
  );
}
