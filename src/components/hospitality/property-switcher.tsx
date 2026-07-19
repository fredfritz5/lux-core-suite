import { Building2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePropertyContext } from "@/hooks/use-property-context";

// Only ever visible for a multi-property tenant — a single-property tenant
// (the common case) has nothing to switch between, so this renders nothing
// rather than a dropdown with one disabled option.
export function PropertySwitcher() {
  const { properties, selectedPropertyId, setSelectedPropertyId } = usePropertyContext();

  if (properties.length <= 1) return null;

  return (
    <Select value={selectedPropertyId} onValueChange={setSelectedPropertyId}>
      <SelectTrigger className="w-[200px]">
        <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <SelectValue placeholder="Select property" />
      </SelectTrigger>
      <SelectContent>
        {properties.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
