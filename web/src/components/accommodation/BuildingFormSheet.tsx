import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { ApiError } from "@/lib/api/client";
import { accommodationKeys, createBuilding, updateBuilding, type BuildingInput } from "@/lib/api/accommodation";
import type { Building } from "@/lib/api/types";

const empty: Record<keyof BuildingInput, string> = {
  name: "", code: "", addressLine1: "", addressLine2: "", city: "", region: "",
  country: "", postalCode: "", latitude: "", longitude: "", accessInstructions: "",
};

export function validateBuildingForm(values: typeof empty): string | null {
  if (!values.name.trim()) return "Enter a building name.";
  if (values.name.trim().length > 120) return "The building name must be 120 characters or fewer.";
  if (!values.code.trim()) return "Enter a short building code.";
  if (values.code.trim().length > 32) return "The building code must be 32 characters or fewer.";
  if (values.country && !/^[A-Za-z]{2}$/.test(values.country.trim())) return "Use a two-letter country code, such as KE.";
  if (Boolean(values.latitude) !== Boolean(values.longitude)) return "Provide both latitude and longitude, or leave both blank.";
  if (values.latitude && (Number(values.latitude) < -90 || Number(values.latitude) > 90)) return "Latitude must be between -90 and 90.";
  if (values.longitude && (Number(values.longitude) < -180 || Number(values.longitude) > 180)) return "Longitude must be between -180 and 180.";
  return null;
}

function initial(building?: Building | null): typeof empty {
  if (!building) return { ...empty };
  return Object.fromEntries(Object.keys(empty).map((key) => [key, String(building[key as keyof Building] ?? "")])) as typeof empty;
}

export function BuildingFormSheet({ open, onOpenChange, propertyId, building }: {
  open: boolean; onOpenChange: (open: boolean) => void; propertyId: string; building?: Building | null;
}) {
  const [values, setValues] = useState(() => initial(building));
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  useEffect(() => { if (open) { setValues(initial(building)); setError(null); } }, [open, building]);

  const save = useMutation({
    mutationFn: () => {
      const payload: BuildingInput = {
        name: values.name.trim(), code: values.code.trim().toUpperCase(),
        addressLine1: values.addressLine1.trim() || null, addressLine2: values.addressLine2.trim() || null,
        city: values.city.trim() || null, region: values.region.trim() || null,
        country: values.country.trim().toUpperCase() || null, postalCode: values.postalCode.trim() || null,
        latitude: values.latitude ? Number(values.latitude) : null,
        longitude: values.longitude ? Number(values.longitude) : null,
        accessInstructions: values.accessInstructions.trim() || null,
      };
      return building ? updateBuilding(propertyId, building.id, payload) : createBuilding(propertyId, payload);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: accommodationKeys.buildings(propertyId) });
      await queryClient.invalidateQueries({ queryKey: accommodationKeys.setupStatus(propertyId) });
      toast.success(building ? "Building updated" : "Building created");
      onOpenChange(false);
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : "The building could not be saved."),
  });
  const set = (key: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const submit = (e: React.FormEvent) => { e.preventDefault(); const issue = validateBuildingForm(values); setError(issue); if (!issue && !save.isPending) save.mutate(); };

  return <Sheet open={open} onOpenChange={onOpenChange}>
    <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-xl">
      <div className="border-b border-hairline bg-surface-secondary px-5 py-4 pr-12">
        <SheetTitle className="font-display text-2xl font-normal text-ink">{building ? "Edit building" : "Add a building"}</SheetTitle>
        <SheetDescription>Buildings are optional locations inside the selected branch.</SheetDescription>
      </div>
      <form onSubmit={submit} className="space-y-5 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Building name" required><Input value={values.name} onChange={set("name")} maxLength={120} /></Field>
          <Field label="Code" required><Input value={values.code} onChange={set("code")} maxLength={32} className="uppercase" /></Field>
        </div>
        <Field label="Address line 1"><Input value={values.addressLine1} onChange={set("addressLine1")} maxLength={200} /></Field>
        <Field label="Address line 2"><Input value={values.addressLine2} onChange={set("addressLine2")} maxLength={200} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="City"><Input value={values.city} onChange={set("city")} maxLength={100} /></Field>
          <Field label="Region / county"><Input value={values.region} onChange={set("region")} maxLength={100} /></Field>
          <Field label="Country code"><Input value={values.country} onChange={set("country")} maxLength={2} placeholder="KE" className="uppercase" /></Field>
          <Field label="Postal code"><Input value={values.postalCode} onChange={set("postalCode")} maxLength={20} /></Field>
          <Field label="Latitude"><Input type="number" step="any" value={values.latitude} onChange={set("latitude")} /></Field>
          <Field label="Longitude"><Input type="number" step="any" value={values.longitude} onChange={set("longitude")} /></Field>
        </div>
        <Field label="Access instructions" hint="Visible only to staff with inventory-management permission."><Textarea value={values.accessInstructions} onChange={set("accessInstructions")} maxLength={2000} /></Field>
        {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-hairline pt-4">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : building ? "Save changes" : "Create building"}</Button>
        </div>
      </form>
    </SheetContent>
  </Sheet>;
}

function Field({ label, hint, required, children }: { label: string; hint?: string; required?: boolean; children: React.ReactNode }) {
  return <label className="block text-sm font-medium text-ink">{label}{required && <span className="text-destructive"> *</span>}{children}<span className="mt-1 block text-xs font-normal text-subtle">{hint}</span></label>;
}
