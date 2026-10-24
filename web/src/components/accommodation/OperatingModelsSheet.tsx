import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Info, Loader2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { ConflictList } from "@/components/accommodation/ConflictList";
import { MODEL_ICON } from "@/components/accommodation/model-icons";
import { accommodationKeys, clearOwnerAccommodationModelOverride, conflictFrom, setAccommodationModels } from "@/lib/api/accommodation";
import { ApiError } from "@/lib/api/client";
import { listRooms } from "@/lib/api/tenants";
import {
  MODEL_LABEL,
  MODEL_OPERATIONS_AVAILABLE,
  MODEL_ORDER,
  MODEL_SOURCE_LABEL,
  diffModels,
  sortModels,
} from "@/lib/accommodation-taxonomy";
import type {
  AccommodationModelConfiguration,
  AccommodationModelScope,
  AccommodationOperatingModel,
} from "@/lib/api/types";

// S-3 — "How do you run this branch?" Choose which of the five operating
// models this branch runs (and, for organization-wide administrators
// only, the organization default that branches without their own setting
// follow).
//
// Commit semantics (F8): saving IS activation — PUT /accommodation/models
// writes ACTIVE rows at once; there is no draft. Removing a model asks for
// confirmation first, and the server still refuses (409) a removal that
// would strand a future commitment; that answer is shown as a ConflictList,
// and nothing changes.

function activeAt(
  config: AccommodationModelConfiguration,
  scope: AccommodationModelScope,
): AccommodationOperatingModel[] {
  if (scope === "PROPERTY") return sortModels(config.effective.active);
  const defaults = config.tenantDefaults.filter((r) => r.status === "ACTIVE").map((r) => r.model);
  // No organization default stored yet = the legacy default (Hotel & Lodge).
  return config.tenantDefaults.length === 0 ? ["HOTEL_LODGE"] : sortModels(defaults);
}

export function OperatingModelsSheet({
  open,
  onOpenChange,
  propertyId,
  branchName,
  config,
  canSetOrgDefault,
  simple = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  propertyId: string;
  branchName: string;
  config: AccommodationModelConfiguration;
  // ACTIONS["accommodation.setOrgDefault"] — models.configure + UNRESTRICTED scope.
  canSetOrgDefault: boolean;
  // UX-3 — for a business with a single property: hides "Apply to", the organization-default and
  // branch-override wording, and the "offerings" jargon. The choice is still saved for this property
  // (the same call, same Owner-only authority); only the explanation changes.
  simple?: boolean;
}) {
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<AccommodationModelScope>("PROPERTY");
  const [selected, setSelected] = useState<AccommodationOperatingModel[]>(() =>
    activeAt(config, "PROPERTY"),
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [touched, setTouched] = useState(false);

  const current = useMemo(() => activeAt(config, scope), [config, scope]);
  const change = diffModels(current, selected);
  const catalog =
    config.catalog.length > 0
      ? config.catalog
      : MODEL_ORDER.map((model) => ({
          model,
          label: MODEL_LABEL[model],
          description: "",
          agreement: "HOSPITALITY_STAY" as const,
        }));
  // A single-property Owner whose property still runs on the platform's starting default must be able to
  // confirm "yes, this is what I run" without changing anything — that confirmation is what the setup guide counts.
  const confirmsStartingDefault = simple && scope === "PROPERTY" && config.effective.source === "LEGACY_DEFAULT";
  const canSave = change.changed || confirmsStartingDefault;
  const conflict = conflictFrom(error);

  // Unit labels for a conflict list (GET /rooms is fetched only when a
  // conflict actually names units; same key as the Rooms page).
  const rooms = useQuery({
    queryKey: ["rooms", propertyId],
    queryFn: () => listRooms(propertyId),
    enabled: Boolean(conflict && conflict.commitments.length > 0),
  });
  const unitLabel = (roomId: string) => rooms.data?.find((r) => r.id === roomId)?.label;

  const reset = (nextScope: AccommodationModelScope) => {
    setScope(nextScope);
    setSelected(activeAt(config, nextScope));
    setError(null);
    setTouched(false);
  };

  // Every opening starts from the server's current state for this branch.
  useEffect(() => {
    if (open) reset("PROPERTY");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = useMutation({
    mutationFn: () =>
      setAccommodationModels(propertyId, { scope, activeModels: sortModels(selected) }),
    onSuccess: () => {
      toast.success(
        scope === "TENANT_DEFAULT"
          ? "Organization default saved"
          : `Operating models saved for ${branchName}`,
      );
      if (scope === "TENANT_DEFAULT") {
        queryClient.invalidateQueries({ queryKey: accommodationKeys.all });
      } else {
        queryClient.invalidateQueries({ queryKey: accommodationKeys.models(propertyId) });
        queryClient.invalidateQueries({ queryKey: accommodationKeys.setupStatus(propertyId) });
        queryClient.invalidateQueries({ queryKey: accommodationKeys.guidedSetup(propertyId) });
      }
      // Units' effective offerings are intersected with the active models.
      queryClient.invalidateQueries({ queryKey: ["rooms", propertyId] });
      onOpenChange(false);
    },
    onError: (e: unknown) => setError(e),
  });

  const resetOverride = useMutation({
    mutationFn: () => clearOwnerAccommodationModelOverride(propertyId),
    onSuccess: async () => {
      toast.success(`${branchName} now follows the organization default`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: accommodationKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["rooms", propertyId] }),
      ]);
      setResetOpen(false);
      onOpenChange(false);
    },
    onError: (e: unknown) => setError(e),
  });

  const toggle = (model: AccommodationOperatingModel, on: boolean) => {
    setTouched(true);
    setError(null);
    setSelected((prev) => sortModels(on ? [...prev, model] : prev.filter((m) => m !== model)));
  };

  const submit = () => {
    setTouched(true);
    if (selected.length === 0 || !canSave) return;
    setError(null);
    if (change.removed.length > 0) setConfirmOpen(true);
    else save.mutate();
  };

  const sourceLine =
    scope === "TENANT_DEFAULT"
      ? "Organization default — applies to every branch without its own setting"
      : MODEL_SOURCE_LABEL[config.effective.source];
  const residential = selected.includes("RESIDENTIAL_RENTAL");
  const none = touched && selected.length === 0;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[480px]"
      >
        <div className="border-b border-hairline bg-surface-secondary px-5 py-4 pr-12">
          <SheetTitle className="font-display text-2xl font-normal tracking-[0.02em] text-ink">
            {simple ? "What kind of accommodation do you run?" : "How do you run this branch?"}
          </SheetTitle>
          <SheetDescription className="mt-1 text-[13px] text-subtle">
            {simple ? branchName : `${branchName} · ${sourceLine}`}
          </SheetDescription>
        </div>

        <form
          id="operating-models-form"
          className="flex-1 space-y-5 overflow-y-auto px-5 py-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="flex gap-2.5 rounded-lg border border-hairline bg-card p-3 text-[13px] leading-5 text-ink">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-info" aria-hidden="true" />
            {simple ? (
              <div className="space-y-1.5">
                <p>Tick every way you rent out your places. You can change this later.</p>
                <p className="text-subtle">Nothing opens for bookings until your rooms and prices are set.</p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <p>
                  Turning on a model lets you mark units as available for it. Nothing is sold
                  differently until you set offerings.
                </p>
                <p className="text-subtle">
                  Saving turns your choices on straight away. This branch uses its own choices once
                  you save here; until then it follows the organization default.
                </p>
              </div>
            )}
          </div>

          {canSetOrgDefault && !simple && (
            <fieldset>
              <legend className="text-[11px] font-semibold uppercase tracking-[0.16em] text-subtle">
                Apply to
              </legend>
              <RadioGroup
                value={scope}
                onValueChange={(v) => reset(v as AccommodationModelScope)}
                className="mt-2 gap-2"
              >
                {(
                  [
                    { value: "PROPERTY", title: "This branch", hint: `Only ${branchName}.` },
                    {
                      value: "TENANT_DEFAULT",
                      title: "Organization default",
                      hint: "For branches without their own setting.",
                    },
                  ] as const
                ).map((o) => (
                  <label
                    key={o.value}
                    htmlFor={`scope-${o.value}`}
                    className={cn(
                      "flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border bg-card px-3 py-2.5",
                      scope === o.value
                        ? "border-primary bg-primary-wash"
                        : "border-hairline hover:border-border-strong",
                    )}
                  >
                    <RadioGroupItem id={`scope-${o.value}`} value={o.value} className="mt-0.5" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-ink">{o.title}</span>
                      <span className="block text-[13px] text-subtle">{o.hint}</span>
                    </span>
                  </label>
                ))}
              </RadioGroup>
            </fieldset>
          )}

          {scope === "PROPERTY" && config.propertyOverrides.length > 0 && !simple && (
            <div className="rounded-lg border border-gold/35 bg-gold-soft/50 p-3">
              <p className="text-sm font-semibold text-ink">Branch-specific override is active</p>
              <p className="mt-1 text-[13px] leading-5 text-subtle">
                Resetting removes the full branch configuration and makes it inherit the organization default.
              </p>
              <Button type="button" variant="outline" className="mt-3" onClick={() => setResetOpen(true)}>
                Reset to organization default
              </Button>
            </div>
          )}

          <fieldset aria-describedby={none ? "models-error" : undefined}>
            <legend className="text-[11px] font-semibold uppercase tracking-[0.16em] text-subtle">
              Operating models
            </legend>
            <div className="mt-2 grid gap-2.5">
              {catalog.map((entry) => {
                const checked = selected.includes(entry.model);
                const Icon = MODEL_ICON[entry.model];
                const id = `model-${entry.model}`;
                return (
                  <label
                    key={entry.model}
                    htmlFor={id}
                    className={cn(
                      "flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border bg-card p-4 transition-colors",
                      checked
                        ? "border-primary bg-primary-wash"
                        : "border-hairline hover:border-border-strong",
                    )}
                  >
                    <Checkbox
                      id={id}
                      checked={checked}
                      onCheckedChange={(v) => toggle(entry.model, v === true)}
                      className="mt-0.5 h-5 w-5"
                    />
                    <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                        {entry.label}
                        {!MODEL_OPERATIONS_AVAILABLE[entry.model] && (
                          <span className="rounded-full bg-surface-secondary px-2 py-0.5 text-[11px] font-semibold text-subtle">Coming soon</span>
                        )}
                      </span>
                      {entry.description && (
                        <span className="mt-0.5 block text-[13px] leading-5 text-subtle">
                          {entry.description}
                        </span>
                      )}
                      {!MODEL_OPERATIONS_AVAILABLE[entry.model] && (
                        <span className="mt-1 block text-[13px] leading-5 text-subtle">
                          You can set up units and prices now. Taking bookings and running day-to-day operations for this model arrive in a later update.
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
            {none && (
              <p
                id="models-error"
                className="mt-2 flex items-center gap-1.5 text-[13px] font-medium text-error"
              >
                <AlertCircle className="h-4 w-4" aria-hidden="true" /> Keep at least one model
                turned on.
              </p>
            )}
          </fieldset>

          {residential && (
            <div className="rounded-lg border border-info/25 bg-info-bg p-3 text-[13px] leading-5 text-ink">
              Tenancies are legal agreements. The platform records them but does not supply legal
              advice. Tenancy tools (agreements, rent and deposits) arrive in a later update; you
              can already register these units.
            </div>
          )}

          {conflict ? (
            <ConflictList
              message={conflict.message}
              commitments={conflict.commitments}
              unitLabel={unitLabel}
              guidance="Nothing was changed. Cancel or move these first, or keep this model turned on."
            />
          ) : error ? (
            <div
              role="alert"
              className="flex gap-2.5 rounded-lg border border-error/30 bg-error-bg p-3 text-[13px] leading-5 text-ink"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-error" aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  {error instanceof ApiError && error.status === 403
                    ? "You can't make this change"
                    : "Couldn't save"}
                </p>
                <p className="mt-0.5">
                  {error instanceof Error ? error.message : "Check your connection and try again."}
                </p>
              </div>
            </div>
          ) : null}
        </form>

        <div className="flex items-center justify-end gap-2 border-t border-hairline bg-card px-5 py-4">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="operating-models-form"
            disabled={save.isPending || !canSave || selected.length === 0}
          >
            {save.isPending ? (
              <>
                <Loader2 className="animate-spin" aria-hidden="true" /> Saving…
              </>
            ) : change.added.length > 0 ? (
              "Save and turn on"
            ) : (
              "Save"
            )}
          </Button>
        </div>

        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="font-sans">
                Turn off {change.removed.map((m) => MODEL_LABEL[m]).join(", ")}?
              </AlertDialogTitle>
              <AlertDialogDescription className="text-subtle">
                Units keep their offering history; they just can't be sold as this until you turn it
                back on.
                {scope === "TENANT_DEFAULT"
                  ? " This changes the default for every branch without its own setting."
                  : ""}{" "}
                If upcoming stays or holds depend on it, nothing will change and you'll see what's
                in the way.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it on</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  setConfirmOpen(false);
                  save.mutate();
                }}
              >
                Turn off and save
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="font-sans">Reset {branchName} to the organization default?</AlertDialogTitle>
              <AlertDialogDescription className="text-subtle">
                The branch override will be removed. If future stays depend on a model that would turn off, the server will refuse the reset and show the commitments.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep branch settings</AlertDialogCancel>
              <AlertDialogAction disabled={resetOverride.isPending} onClick={(event) => { event.preventDefault(); resetOverride.mutate(); }}>
                {resetOverride.isPending ? "Resetting…" : "Reset override"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}
