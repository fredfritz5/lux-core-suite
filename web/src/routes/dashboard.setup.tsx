import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { OpsShell } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { ErrorState } from "@/components/shared/ErrorState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OperatingModelsSheet } from "@/components/accommodation/OperatingModelsSheet";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { updateProperty } from "@/lib/api/tenants";
import { accommodationKeys, getAccommodationModels, getGuidedSetup, type GuidedStep } from "@/lib/api/accommodation";

export const Route = createFileRoute("/dashboard/setup")({
  head: () => ({ meta: [{ title: "Setup guide | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: SetupGuidePage,
});

// The guided Accommodation setup (UX-3). Six plain-language steps, each showing what is done, what is
// missing and what to do next. Everything is read from the server (GET /accommodation/guided-setup), which
// derives progress from what is saved — nothing is stored in this page — so leaving, refreshing or coming
// back from another device always shows where things really are. It guides the Owner to the existing
// screens (units, prices, team); it does not rebuild them.
function SetupGuidePage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const queryClient = useQueryClient();
  const { filterPropertyId, properties } = usePropertyContext();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editing, setEditing] = useState(false);

  const setup = useQuery({
    queryKey: accommodationKeys.guidedSetup(filterPropertyId ?? ""),
    queryFn: () => getGuidedSetup(filterPropertyId!),
    enabled: isReady && Boolean(filterPropertyId),
  });
  const models = useQuery({
    queryKey: accommodationKeys.models(filterPropertyId ?? ""),
    queryFn: () => getAccommodationModels(filterPropertyId!),
    enabled: isReady && Boolean(filterPropertyId),
  });
  const property = properties.find((p) => p.id === filterPropertyId);
  const singleProperty = properties.length === 1;

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  }

  const data = setup.data;
  const next = data?.steps.find((s) => s.key === data.nextStepKey);

  const runAction = (step: GuidedStep) => {
    if (step.action?.kind === "choose-models") setPickerOpen(true);
    if (step.action?.kind === "edit-property") setEditing(true);
  };

  return (
    <OpsShell brand="Accommodation" role={`Owner · ${user!.email}`} items={navItems} propertySwitcher breadcrumbs={[{ label: "Setup guide" }]}>
      <PageHeader
        title={data ? `Let's get ${data.propertyName} ready` : "Setup guide"}
        subtitle="A few simple steps, one at a time. Your progress is saved automatically, so you can leave and come back whenever you like."
      />

      {!filterPropertyId ? (
        <p className="mt-6 text-sm text-subtle">Choose a property to see its setup.</p>
      ) : setup.isLoading ? (
        <div role="status" className="mt-6 flex items-center gap-3 rounded-xl border border-hairline bg-card p-6 text-subtle"><Loader2 className="h-5 w-5 animate-spin" /> Checking your setup…</div>
      ) : setup.isError || !data ? (
        <div className="mt-6 rounded-xl border border-hairline bg-card"><ErrorState title="Your setup could not be loaded" description={setup.error instanceof Error ? setup.error.message : undefined} onRetry={() => void setup.refetch()} /></div>
      ) : (
        <>
          <section aria-label="Setup progress" className="mt-6 rounded-xl border border-hairline bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">{data.doneCount} of {data.total} steps done</p>
              {data.complete && <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Ready for bookings</span>}
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-secondary" role="progressbar" aria-valuemin={0} aria-valuemax={data.total} aria-valuenow={data.doneCount} aria-label="Setup progress">
              <div className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(data.doneCount / data.total) * 100}%` }} />
            </div>
            {next && !data.complete && (
              <p className="mt-3 text-sm text-subtle">Next: <span className="font-semibold text-ink">{next.title}</span></p>
            )}
            {data.complete && <p className="mt-3 text-sm text-subtle">Everything needed to take bookings is in place. You can change any step later.</p>}
          </section>

          <ol className="mt-5 space-y-3" aria-label="Setup steps">
            {data.steps.map((step, index) => {
              const done = step.status === "DONE";
              const isNext = step.key === data.nextStepKey;
              return (
                <li key={step.key} className={`rounded-xl border bg-card p-4 sm:p-5 ${isNext ? "border-primary shadow-sm" : "border-hairline"}`} aria-current={isNext ? "step" : undefined}>
                  <div className="flex items-start gap-3">
                    <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-semibold ${done ? "bg-primary text-primary-foreground" : isNext ? "border-2 border-primary text-primary" : "border border-hairline text-subtle"}`} aria-hidden="true">
                      {done ? <Check className="h-4 w-4" /> : index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <h2 className="font-display text-xl text-ink">{step.title}</h2>
                        <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${done ? "bg-primary-soft text-primary" : step.optional ? "bg-surface-secondary text-subtle" : "bg-warning-bg text-warning"}`}>
                          {done ? "Done" : step.optional ? "Optional" : "To do"}
                        </span>
                      </div>
                      <p className="mt-1 text-sm leading-6 text-subtle">{step.summary}</p>

                      {step.blockers.length > 0 && (
                        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-subtle">
                          {step.blockers.map((b) => <li key={b}>{b}</li>)}
                        </ul>
                      )}

                      {step.key === "property" && editing && property ? (
                        <PropertyForm
                          propertyId={property.id}
                          initial={{ name: property.name, address: property.address ?? "", phone: property.phone ?? "" }}
                          onDone={async () => {
                            setEditing(false);
                            await queryClient.invalidateQueries({ queryKey: ["properties"] });
                            await queryClient.invalidateQueries({ queryKey: accommodationKeys.guidedSetup(property.id) });
                          }}
                          onCancel={() => setEditing(false)}
                        />
                      ) : (
                        step.action && (
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            {step.action.kind === "link" ? (
                              <Button asChild variant={isNext || !done ? "default" : "outline"}>
                                <Link to={step.action.path}>{step.action.label} <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
                              </Button>
                            ) : (
                              <Button variant={isNext || !done ? "default" : "outline"} onClick={() => runAction(step)}>{step.action.label}</Button>
                            )}
                            {/* UX-5: the second way in. Typing the units in and importing a spreadsheet end in the
                                same validated inventory, and this step turns Done from the saved units either way. */}
                            {step.key === "units" && (
                              <Button asChild variant="outline">
                                <Link to="/dashboard/data-import">Import from Excel instead</Link>
                              </Button>
                            )}
                          </div>
                        )
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>

          <p className="mt-6 text-sm text-subtle">
            Looking for something more detailed? <Link to="/dashboard/accommodation" className="font-semibold text-primary underline">Open advanced accommodation settings</Link>.
          </p>

          {models.data && property && (
            <OperatingModelsSheet
              open={pickerOpen}
              onOpenChange={(open) => {
                setPickerOpen(open);
                if (!open) void queryClient.invalidateQueries({ queryKey: accommodationKeys.guidedSetup(property.id) });
              }}
              propertyId={property.id}
              branchName={property.name}
              config={models.data}
              canSetOrgDefault={false}
              simple={singleProperty}
            />
          )}
        </>
      )}
    </OpsShell>
  );
}

function PropertyForm({ propertyId, initial, onDone, onCancel }: { propertyId: string; initial: { name: string; address: string; phone: string }; onDone: () => void | Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(initial.name);
  const [address, setAddress] = useState(initial.address);
  const [phone, setPhone] = useState(initial.phone);
  const [error, setError] = useState("");
  useEffect(() => setError(""), [name, address, phone]);

  const save = useMutation({
    mutationFn: () => updateProperty(propertyId, { name: name.trim(), address: address.trim(), phone: phone.trim() }),
    onSuccess: async () => {
      toast.success("Property details saved");
      await onDone();
    },
    onError: (e: unknown) => setError(e instanceof Error ? e.message : "Could not save. Please try again."),
  });

  return (
    <form
      className="mt-3 grid max-w-xl gap-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return setError("Enter your property's name.");
        if (!address.trim() && !phone.trim()) return setError("Add an address or a phone number so guests can find you.");
        save.mutate();
      }}
    >
      <div>
        <Label htmlFor="setup-property-name" className="text-xs">Property name</Label>
        <Input id="setup-property-name" className="mt-1" value={name} onChange={(e) => setName(e.target.value)} autoComplete="organization" />
      </div>
      <div>
        <Label htmlFor="setup-property-address" className="text-xs">Address or town</Label>
        <Input id="setup-property-address" className="mt-1" value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" placeholder="Westlands, Nairobi" />
      </div>
      <div>
        <Label htmlFor="setup-property-phone" className="text-xs">Phone number</Label>
        <Input id="setup-property-phone" className="mt-1" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" inputMode="tel" placeholder="0700 000 000" />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}>{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save details</Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
