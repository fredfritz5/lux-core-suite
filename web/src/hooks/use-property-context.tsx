import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { listProperties } from "@/lib/api/tenants";
import type { Property } from "@/lib/api/types";

const STORAGE_KEY = "hc_selected_property_id";

// The sentinel for "every property, blended" — distinct from any real
// property id (which are cuids), so it can never collide with one.
export const ALL_PROPERTIES = "ALL" as const;

interface PropertyContextValue {
  properties: Property[];
  // Raw selection, including the ALL_PROPERTIES sentinel — only the
  // switcher UI itself should read this directly.
  selectedPropertyId: string | undefined;
  setSelectedPropertyId: (id: string) => void;
  // The actual value every list/report query should filter by:
  // undefined when ALL_PROPERTIES is selected (meaning "don't filter"),
  // otherwise the real property id. This is what every page's query calls
  // should use — never selectedPropertyId directly — so "All properties"
  // means "no propertyId filter" instead of a literal, nonexistent id.
  filterPropertyId: string | undefined;
  isLoading: boolean;
}

const PropertyContext = createContext<PropertyContextValue | undefined>(undefined);

// The "top level" every property-scoped page reads from — a tenant with
// more than one property (a real hotel group, not the common single-
// property case) gets a switcher; every list/report/create action below it
// scopes to whichever property is currently selected, so a room, an
// expense, or a dashboard number from Property A never bleeds into
// Property B's view, unless "All properties" is chosen. Persisted to
// localStorage so it survives a refresh.
export function PropertyProvider({ children }: { children: ReactNode }) {
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties });
  const [selectedPropertyId, setSelectedPropertyIdState] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    return window.localStorage.getItem(STORAGE_KEY) ?? undefined;
  });

  // Keep the empty fallback stable. A new [] on every render would make the
  // effect and context value appear to change even while the query is idle.
  const list = useMemo(() => properties.data ?? [], [properties.data]);

  useEffect(() => {
    if (list.length === 0) return;
    const stillValid =
      selectedPropertyId === ALL_PROPERTIES ||
      (selectedPropertyId && list.some((p) => p.id === selectedPropertyId));
    if (!stillValid) {
      // Falls back to "All properties" rather than an arbitrary property —
      // this is also what happens the very first time (no saved
      // selection yet) and whenever a previously-selected property has
      // been deleted out from under the current selection.
      setSelectedPropertyIdState(ALL_PROPERTIES);
      window.localStorage.setItem(STORAGE_KEY, ALL_PROPERTIES);
    }
    // Only re-run when the property list itself changes shape — not on
    // every selectedPropertyId change, or picking a property would
    // immediately get overwritten by this same effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.map((p) => p.id).join(",")]);

  const setSelectedPropertyId = (id: string) => {
    setSelectedPropertyIdState(id);
    window.localStorage.setItem(STORAGE_KEY, id);
  };

  const filterPropertyId = selectedPropertyId === ALL_PROPERTIES ? undefined : selectedPropertyId;

  const value = useMemo(
    () => ({
      properties: list,
      selectedPropertyId,
      setSelectedPropertyId,
      filterPropertyId,
      isLoading: properties.isLoading,
    }),
    [list, selectedPropertyId, filterPropertyId, properties.isLoading],
  );

  return <PropertyContext.Provider value={value}>{children}</PropertyContext.Provider>;
}

export function usePropertyContext(): PropertyContextValue {
  const ctx = useContext(PropertyContext);
  if (!ctx) throw new Error("usePropertyContext must be used within a PropertyProvider");
  return ctx;
}
