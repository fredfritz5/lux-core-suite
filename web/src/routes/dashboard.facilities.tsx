import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarRange, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { createFacility, deleteFacility, listFacilities } from "@/lib/api/facilities";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";
import {
  FACILITY_TYPE_FIELDS,
  type FacilitySettings,
  type FacilitySettingsValue,
} from "@/lib/facility-fields";
import type { Facility, FacilityPricingMode, FacilityType } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/facilities")({
  head: () => ({ meta: [{ title: "Facilities — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <PropertyProvider>
      <FacilitiesPage />
    </PropertyProvider>
  ),
});

const FACILITY_TYPES: FacilityType[] = [
  "EVENT_SPACE",
  "CONFERENCE_ROOM",
  "POOL",
  "GYM",
  "SPA",
  "RESTAURANT_TABLE",
  "OTHER",
];

function FacilitiesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const facilities = useQuery({
    queryKey: ["facilities", filterPropertyId],
    queryFn: () => listFacilities(filterPropertyId),
    enabled: isReady,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["facilities"] });
  const remove = useMutation({
    mutationFn: deleteFacility,
    onSuccess: () => {
      toast.success("Facility removed");
      invalidate();
    },
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not remove facility."),
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = facilities.data ?? [];
  const byType = FACILITY_TYPES.map((t) => ({
    type: t,
    count: all.filter((f) => f.type === t).length,
  })).filter((g) => g.count > 0);

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <CalendarRange className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Facilities</h1>
        </div>
        <div className="flex items-center gap-3">
          <PropertySwitcher />
          {filterPropertyId && (
            <NewFacilityDialog propertyId={filterPropertyId} onCreated={invalidate} />
          )}
        </div>
      </div>

      <div className="mt-8 flex flex-wrap gap-4">
        <div className="w-44">
          <StatCard label="Total facilities" value={String(all.length)} tone="primary" />
        </div>
        {byType.slice(0, 3).map((g) => (
          <div key={g.type} className="w-44">
            <StatCard label={g.type.replace(/_/g, " ")} value={String(g.count)} />
          </div>
        ))}
      </div>

      <div className="mt-8">
        <Panel title={`All facilities · ${all.length}`}>
          {facilities.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : all.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">
              No facilities set up yet — add one to make it bookable on the guest site.
            </p>
          ) : (
            <div className="grid gap-4 p-6 md:grid-cols-2 xl:grid-cols-3">
              {all.map((f) => (
                <FacilityCard key={f.id} facility={f} onDelete={() => remove.mutate(f.id)} />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

function FacilityCard({ facility, onDelete }: { facility: Facility; onDelete: () => void }) {
  return (
    <div className="border border-hairline p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-subtle">
            {facility.type.replace(/_/g, " ")}
          </div>
          <div className="mt-1 font-semibold text-lg">{facility.name}</div>
        </div>
        <button
          onClick={onDelete}
          className="p-1.5 text-subtle hover:text-destructive"
          title="Remove facility"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
      {facility.description && <p className="mt-2 text-sm text-subtle">{facility.description}</p>}
      <div className="mt-4 flex items-center gap-4 text-sm">
        {facility.capacity != null && (
          <span className="text-subtle">Capacity {facility.capacity}</span>
        )}
        <span className="font-semibold">
          {currency(Number(facility.basePrice))}
          <span className="text-subtle text-xs">
            {" "}
            {facility.pricingMode === "HOURLY" ? "/ hour" : "flat"}
          </span>
        </span>
      </div>
      <div className="mt-4 border-t border-hairline pt-4">
        <MediaUploader category="FACILITY" linkedToId={facility.id} label="Photos" />
      </div>
    </div>
  );
}

function NewFacilityDialog({
  propertyId,
  onCreated,
}: {
  propertyId?: string;
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<FacilityType>("EVENT_SPACE");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [capacity, setCapacity] = useState("");
  const [pricingMode, setPricingMode] = useState<FacilityPricingMode>("FLAT");
  const [basePrice, setBasePrice] = useState("");
  const [settings, setSettings] = useState<FacilitySettings>({});
  const [otherJson, setOtherJson] = useState("");

  const fieldDefs = FACILITY_TYPE_FIELDS[type] ?? [];

  const reset = () => {
    setType("EVENT_SPACE");
    setName("");
    setDescription("");
    setCapacity("");
    setPricingMode("FLAT");
    setBasePrice("");
    setSettings({});
    setOtherJson("");
  };

  const create = useMutation({
    mutationFn: createFacility,
    onSuccess: () => {
      toast.success("Facility created");
      onCreated();
      setOpen(false);
      reset();
    },
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not create facility."),
  });

  const setField = (key: string, value: FacilitySettingsValue) =>
    setSettings((s) => ({ ...s, [key]: value }));

  const submit = () => {
    if (!propertyId || !name.trim() || !basePrice) {
      toast.error("Fill in name and base price.");
      return;
    }
    let finalSettings: Record<string, unknown> = settings;
    if (type === "OTHER" && otherJson.trim()) {
      try {
        finalSettings = JSON.parse(otherJson);
      } catch {
        toast.error("Settings must be valid JSON.");
        return;
      }
    }
    create.mutate({
      propertyId,
      type,
      name: name.trim(),
      description: description || undefined,
      capacity: capacity ? Number(capacity) : undefined,
      settings: finalSettings,
      pricingMode,
      basePrice: Number(basePrice),
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New facility
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-sans">New facility</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Type</Label>
            <Select
              value={type}
              onValueChange={(v) => {
                setType(v as FacilityType);
                setSettings({});
              }}
            >
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FACILITY_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Name</Label>
            <Input
              className="mt-1.5"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Garden Pavilion"
            />
          </div>
          <div>
            <Label>Description (optional)</Label>
            <Textarea
              className="mt-1.5"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
            />
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <Label>Capacity (optional)</Label>
              <Input
                type="number"
                className="mt-1.5"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </div>
            <div>
              <Label>Pricing</Label>
              <Select
                value={pricingMode}
                onValueChange={(v) => setPricingMode(v as FacilityPricingMode)}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="FLAT">Flat</SelectItem>
                  <SelectItem value="HOURLY">Hourly</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Base price (KSh)</Label>
              <Input
                type="number"
                className="mt-1.5"
                value={basePrice}
                onChange={(e) => setBasePrice(e.target.value)}
              />
            </div>
          </div>

          {type === "OTHER" ? (
            <div>
              <Label>Settings JSON (optional)</Label>
              <Textarea
                className="mt-1.5 font-mono text-xs"
                value={otherJson}
                onChange={(e) => setOtherJson(e.target.value)}
                rows={4}
                placeholder='{"note": "Anything specific to this facility"}'
              />
            </div>
          ) : (
            fieldDefs.length > 0 && (
              <div className="border-t border-hairline pt-4 grid gap-4">
                <div className="text-[10px] uppercase tracking-widest text-subtle">
                  {type.replace(/_/g, " ")} details
                </div>
                {fieldDefs.map((def) => (
                  <FieldInput
                    key={def.key}
                    def={def}
                    value={settings[def.key]}
                    onChange={(v) => setField(def.key, v)}
                  />
                ))}
              </div>
            )
          )}

          <button
            onClick={submit}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create facility"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FieldInput({
  def,
  value,
  onChange,
}: {
  def: NonNullable<(typeof FACILITY_TYPE_FIELDS)[FacilityType]>[number];
  value: FacilitySettingsValue;
  onChange: (v: FacilitySettingsValue) => void;
}) {
  switch (def.kind) {
    case "select":
      return (
        <div>
          <Label>{def.label}</Label>
          <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
            <SelectTrigger className="mt-1.5">
              <SelectValue placeholder="Select…" />
            </SelectTrigger>
            <SelectContent>
              {def.options.map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      );
    case "checkboxes": {
      const selected = Array.isArray(value) ? value : [];
      return (
        <div>
          <Label>{def.label}</Label>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {def.options.map((o) => {
              const checked = selected.includes(o);
              return (
                <label key={o} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={checked}
                    onCheckedChange={(c) =>
                      onChange(c ? [...selected, o] : selected.filter((s) => s !== o))
                    }
                  />
                  {o}
                </label>
              );
            })}
          </div>
        </div>
      );
    }
    case "boolean":
      return (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={Boolean(value)} onCheckedChange={(c) => onChange(Boolean(c))} />
          {def.label}
        </label>
      );
    case "textarea":
      return (
        <div>
          <Label>{def.label}</Label>
          <Textarea
            className="mt-1.5"
            rows={2}
            placeholder={def.placeholder}
            value={typeof value === "string" ? value : ""}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      );
    case "number":
      return (
        <div>
          <Label>{def.label}</Label>
          <Input
            type="number"
            className="mt-1.5"
            value={typeof value === "number" ? value : ""}
            onChange={(e) => onChange(e.target.value ? Number(e.target.value) : undefined)}
          />
        </div>
      );
    case "time":
      return (
        <div>
          <Label>{def.label}</Label>
          <Input
            type="time"
            className="mt-1.5"
            value={typeof value === "string" ? value : ""}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      );
    default:
      return (
        <div>
          <Label>{def.label}</Label>
          <Input
            className="mt-1.5"
            value={typeof value === "string" ? value : ""}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      );
  }
}
