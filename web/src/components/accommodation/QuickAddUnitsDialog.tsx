import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/client";
import { accommodationKeys } from "@/lib/api/accommodation";
import { quickSetupUnits, type QuickSetupGroupInput } from "@/lib/api/tenants";
import type { RoomType } from "@/lib/api/types";
import { previewLabels, suggestPrefix, summarizeLabels } from "@/lib/accommodation/quickAdd";

// UX-5 — the simple way to put physical inventory into Razzo: "I have 12
// Standard Rooms and 8 Deluxe Rooms." The Owner picks (or names) the type,
// says how many, and — if they want — how the rooms are numbered. One click
// creates every type and unit together, or nothing at all (the server does
// it in a single transaction through the same services as the detailed
// screens). Buildings, furnishing, bedrooms, eligibility and composite units
// stay on the detailed unit editor, one click away after adding.

const NEW_TYPE = "NEW";
let nextKey = 1;

interface Row {
  key: number;
  type: string; // an existing RoomType id, or NEW_TYPE
  name: string;
  rate: string;
  adults: string;
  children: string;
  count: string;
  prefix: string;
  prefixEdited: boolean;
  start: string;
}

function blankRow(roomTypes: RoomType[]): Row {
  const first = roomTypes[0];
  return {
    key: nextKey++,
    type: first ? first.id : NEW_TYPE,
    name: "",
    rate: "",
    adults: "2",
    children: "0",
    count: "",
    prefix: first ? suggestPrefix(first.name) : "",
    prefixEdited: false,
    start: "1",
  };
}

function rowErrors(row: Row): string[] {
  const errors: string[] = [];
  const count = Number(row.count);
  if (!Number.isInteger(count) || count < 1 || count > 200) errors.push("Enter how many (1 to 200).");
  if (row.type === NEW_TYPE) {
    if (!row.name.trim()) errors.push("Give this type a name.");
    const rate = Number(row.rate);
    if (!(rate > 0)) errors.push("Enter the nightly rate.");
  }
  const start = Number(row.start);
  if (!Number.isInteger(start) || start < 0) errors.push("Starting number must be 0 or more.");
  return errors;
}

export function QuickAddUnitsDialog({
  propertyId,
  roomTypes,
  trigger,
  onDone,
}: {
  propertyId: string;
  roomTypes: RoomType[];
  trigger: React.ReactNode;
  onDone?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Row[]>(() => [blankRow(roomTypes)]);
  const [showErrors, setShowErrors] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const reset = () => {
    setRows([blankRow(roomTypes)]);
    setShowErrors(false);
    setServerError(null);
  };
  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const total = rows.reduce((n, r) => n + (Number.isInteger(Number(r.count)) ? Math.max(0, Number(r.count)) : 0), 0);
  const allErrors = rows.map(rowErrors);
  const hasErrors = allErrors.some((e) => e.length > 0) || total > 200 || total === 0;

  const create = useMutation({
    mutationFn: () => {
      const groups: QuickSetupGroupInput[] = rows.map((r) => ({
        ...(r.type === NEW_TYPE
          ? {
              name: r.name.trim(),
              basePrice: Number(r.rate),
              maxAdults: r.adults ? Number(r.adults) : undefined,
              maxChildren: r.children !== "" ? Number(r.children) : undefined,
            }
          : { roomTypeId: r.type }),
        count: Number(r.count),
        labelPrefix: r.prefix.trim() || undefined,
        startNumber: Number(r.start),
      }));
      return quickSetupUnits({ propertyId, groups });
    },
    onSuccess: (result) => {
      toast.success(`${result.totalUnits} ${result.totalUnits === 1 ? "unit" : "units"} added.`);
      void queryClient.invalidateQueries({ queryKey: ["rooms"] });
      void queryClient.invalidateQueries({ queryKey: ["room-types"] });
      void queryClient.invalidateQueries({ queryKey: accommodationKeys.setupStatus(propertyId) });
      void queryClient.invalidateQueries({ queryKey: accommodationKeys.guidedSetup(propertyId) });
      void queryClient.invalidateQueries({ queryKey: accommodationKeys.readiness(propertyId) });
      setOpen(false);
      reset();
      onDone?.();
    },
    onError: (error: unknown) => {
      setServerError(error instanceof ApiError ? error.message : "Could not add these units. Nothing was changed.");
    },
  });

  const submit = () => {
    setServerError(null);
    if (hasErrors) {
      setShowErrors(true);
      return;
    }
    create.mutate();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-sans">Add rooms or apartments</DialogTitle>
          <DialogDescription>
            Choose the type, say how many you have, and we create every one. You can add several types at once.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {rows.map((row, index) => {
            const errors = allErrors[index];
            const count = Number(row.count);
            const start = Number(row.start);
            const labels = Number.isInteger(count) && count > 0 && count <= 200 && Number.isInteger(start) ? previewLabels(row.prefix.trim(), start, count) : [];
            const isNew = row.type === NEW_TYPE;
            const idPrefix = `qa-${row.key}`;
            return (
              <fieldset key={row.key} className="rounded-lg border border-hairline p-4">
                <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-subtle">Type {index + 1}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs text-subtle" htmlFor={`${idPrefix}-type`}>
                    What kind of unit
                    <select
                      id={`${idPrefix}-type`}
                      className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                      value={row.type}
                      onChange={(e) => {
                        const value = e.target.value;
                        const existing = roomTypes.find((t) => t.id === value);
                        update(row.key, { type: value, ...(row.prefixEdited ? {} : { prefix: existing ? suggestPrefix(existing.name) : suggestPrefix(row.name) }) });
                      }}
                    >
                      {roomTypes.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                      <option value={NEW_TYPE}>➕ A new type…</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs text-subtle" htmlFor={`${idPrefix}-count`}>
                    How many do you have?
                    <Input id={`${idPrefix}-count`} inputMode="numeric" type="number" min={1} max={200} value={row.count} onChange={(e) => update(row.key, { count: e.target.value })} placeholder="e.g. 12" />
                  </label>
                </div>

                {isNew && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-4">
                    <label className="grid gap-1 text-xs text-subtle sm:col-span-2" htmlFor={`${idPrefix}-name`}>
                      Name of this type
                      <Input
                        id={`${idPrefix}-name`}
                        value={row.name}
                        onChange={(e) => update(row.key, { name: e.target.value, ...(row.prefixEdited ? {} : { prefix: suggestPrefix(e.target.value) }) })}
                        placeholder="e.g. Standard Room"
                        maxLength={120}
                      />
                    </label>
                    <label className="grid gap-1 text-xs text-subtle" htmlFor={`${idPrefix}-rate`}>
                      Price per night (KSh)
                      <Input id={`${idPrefix}-rate`} inputMode="decimal" type="number" min={1} value={row.rate} onChange={(e) => update(row.key, { rate: e.target.value })} placeholder="e.g. 6500" />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="grid gap-1 text-xs text-subtle" htmlFor={`${idPrefix}-adults`}>
                        Adults
                        <Input id={`${idPrefix}-adults`} inputMode="numeric" type="number" min={1} value={row.adults} onChange={(e) => update(row.key, { adults: e.target.value })} />
                      </label>
                      <label className="grid gap-1 text-xs text-subtle" htmlFor={`${idPrefix}-children`}>
                        Children
                        <Input id={`${idPrefix}-children`} inputMode="numeric" type="number" min={0} value={row.children} onChange={(e) => update(row.key, { children: e.target.value })} />
                      </label>
                    </div>
                  </div>
                )}

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1 text-xs text-subtle" htmlFor={`${idPrefix}-prefix`}>
                    Number them like (optional)
                    <Input id={`${idPrefix}-prefix`} value={row.prefix} maxLength={20} onChange={(e) => update(row.key, { prefix: e.target.value, prefixEdited: true })} placeholder="e.g. SR-  (leave empty for plain numbers)" />
                  </label>
                  <label className="grid gap-1 text-xs text-subtle" htmlFor={`${idPrefix}-start`}>
                    Starting at
                    <Input id={`${idPrefix}-start`} inputMode="numeric" type="number" min={0} value={row.start} onChange={(e) => update(row.key, { start: e.target.value })} />
                  </label>
                </div>

                <p className="mt-3 min-h-5 text-xs text-subtle" aria-live="polite">
                  {labels.length > 0 ? (
                    <>
                      You will get <strong className="text-ink">{labels.length}</strong>: {summarizeLabels(labels)}
                    </>
                  ) : (
                    "Enter how many to see the room numbers."
                  )}
                </p>
                {showErrors && errors.length > 0 && (
                  <ul role="alert" className="mt-2 list-disc pl-5 text-xs text-destructive">
                    {errors.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                )}
                {rows.length > 1 && (
                  <button type="button" onClick={() => setRows((rs) => rs.filter((r) => r.key !== row.key))} className="mt-2 inline-flex items-center gap-1 text-xs text-subtle hover:text-destructive focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Remove this type
                  </button>
                )}
              </fieldset>
            );
          })}

          <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, blankRow(roomTypes)])}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add another type
          </Button>

          <p className="rounded-md bg-surface-secondary p-3 text-xs leading-5 text-subtle">
            Need buildings, furnishing, bedrooms, or to choose which kinds of stay a unit can serve? Add the units first, then open any unit to set these. You can also{" "}
            <a className="font-semibold text-primary underline" href="/dashboard/data-import">
              import a spreadsheet
            </a>
            .
          </p>

          {total > 200 && <p role="alert" className="text-xs text-destructive">Add at most 200 units at a time.</p>}
          {serverError && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
              {serverError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
            <span className="text-sm text-subtle">{total > 0 ? `${total} ${total === 1 ? "unit" : "units"} will be added` : "Nothing to add yet"}</span>
            <Button type="button" onClick={submit} disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {total > 0 ? `Add ${total} ${total === 1 ? "unit" : "units"}` : "Add units"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
