import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FACILITY_TYPE_FIELDS, type FacilitySettings } from "@/lib/facility-fields";
import type { FacilityType } from "@/lib/api/types";

// Renders the real, type-specific fields for whichever facility type is
// currently selected — a pool's fields look nothing like a conference
// room's, so this reads a per-type config instead of showing one generic
// box for everything. Returns null for a type with no config (OTHER),
// letting the caller fall back to its own free-form JSON field.
export function FacilitySettingsFields({
  type,
  values,
  onChange,
}: {
  type: FacilityType | undefined;
  values: FacilitySettings;
  onChange: (values: FacilitySettings) => void;
}) {
  const fields = type ? FACILITY_TYPE_FIELDS[type] : undefined;
  if (!fields) return null;

  const set = (key: string, value: FacilitySettings[string]) => onChange({ ...values, [key]: value });

  return (
    <div className="col-span-2 space-y-4 rounded-md border border-border bg-muted/40 p-4">
      <div className="text-eyebrow">Type-specific details</div>
      {fields.map((field) => {
        if (field.kind === "select") {
          const value = (values[field.key] as string | undefined) ?? "";
          return (
            <div key={field.key} className="space-y-1.5">
              <Label>{field.label}</Label>
              <Select value={value} onValueChange={(v) => set(field.key, v)}>
                <SelectTrigger>
                  <SelectValue placeholder={`Select ${field.label.toLowerCase()}`} />
                </SelectTrigger>
                <SelectContent>
                  {field.options.map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        }

        if (field.kind === "checkboxes") {
          const selected = (values[field.key] as string[] | undefined) ?? [];
          return (
            <div key={field.key} className="space-y-1.5">
              <Label>{field.label}</Label>
              <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                {field.options.map((o) => (
                  <label key={o} className="flex items-center gap-2 text-sm text-foreground">
                    <Checkbox
                      checked={selected.includes(o)}
                      onCheckedChange={(checked) =>
                        set(field.key, checked ? [...selected, o] : selected.filter((s) => s !== o))
                      }
                    />
                    {o}
                  </label>
                ))}
              </div>
            </div>
          );
        }

        if (field.kind === "boolean") {
          const checked = Boolean(values[field.key]);
          return (
            <label key={field.key} className="flex items-center gap-2 text-sm text-foreground">
              <Checkbox checked={checked} onCheckedChange={(v) => set(field.key, Boolean(v))} />
              {field.label}
            </label>
          );
        }

        if (field.kind === "textarea") {
          return (
            <div key={field.key} className="space-y-1.5">
              <Label>{field.label}</Label>
              <Textarea
                rows={2}
                placeholder={field.placeholder}
                value={(values[field.key] as string | undefined) ?? ""}
                onChange={(e) => set(field.key, e.target.value)}
              />
            </div>
          );
        }

        // "number" | "time" | "text" all render as a plain Input, just with
        // a different native input type.
        const inputType = field.kind === "number" ? "number" : field.kind === "time" ? "time" : "text";
        return (
          <div key={field.key} className="space-y-1.5">
            <Label>{field.label}</Label>
            <Input
              type={inputType}
              value={(values[field.key] as string | number | undefined) ?? ""}
              onChange={(e) => set(field.key, inputType === "number" ? Number(e.target.value) : e.target.value)}
            />
          </div>
        );
      })}
    </div>
  );
}
