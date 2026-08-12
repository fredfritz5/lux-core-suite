import { Building2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ALL_PROPERTIES, usePropertyContext } from "@/hooks/use-property-context";

// The one place a staff member actually changes which property's data
// they're looking at — every page's queries already filter by
// usePropertyContext().filterPropertyId, but until this existed there was
// no UI at all to move that selection away from whichever property
// happened to load first. Renders nothing for a single-property tenant,
// since there's nothing to switch between.
export function PropertySwitcher() {
  const { properties, selectedPropertyId, setSelectedPropertyId, isLoading } = usePropertyContext();

  if (isLoading || properties.length <= 1) return null;

  return (
    <Select value={selectedPropertyId ?? ALL_PROPERTIES} onValueChange={setSelectedPropertyId}>
      <SelectTrigger className="w-48 text-xs">
        <Building2 className="h-3.5 w-3.5 text-subtle" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_PROPERTIES}>All properties</SelectItem>
        {properties.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
