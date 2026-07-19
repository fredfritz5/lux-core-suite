import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { listProperties } from "@/lib/api/tenants";
import type { Property } from "@/lib/api/types";

const STORAGE_KEY = "hc_selected_property_id";

interface PropertyContextValue {
  properties: Property[];
  selectedPropertyId: string | undefined;
  setSelectedPropertyId: (id: string) => void;
  isLoading: boolean;
}

const PropertyContext = createContext<PropertyContextValue | undefined>(undefined);

// The "top level" every property-scoped page reads from — a tenant with
// more than one property (a real hotel group, not the common single-
// property case) gets a switcher; every list/report/create action below it
// scopes to whichever property is currently selected, so a room, an
// expense, or a dashboard number from Property A never bleeds into
// Property B's view. Persisted to localStorage so it survives a refresh.
export function PropertyProvider({ children }: { children: ReactNode }) {
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties });
  const [selectedPropertyId, setSelectedPropertyIdState] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    return window.localStorage.getItem(STORAGE_KEY) ?? undefined;
  });

  const list = properties.data ?? [];

  useEffect(() => {
    if (list.length === 0) return;
    const stillValid = selectedPropertyId && list.some((p) => p.id === selectedPropertyId);
    if (!stillValid) {
      setSelectedPropertyIdState(list[0].id);
      window.localStorage.setItem(STORAGE_KEY, list[0].id);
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

  const value = useMemo(
    () => ({ properties: list, selectedPropertyId, setSelectedPropertyId, isLoading: properties.isLoading }),
    [list, selectedPropertyId, properties.isLoading],
  );

  return <PropertyContext.Provider value={value}>{children}</PropertyContext.Provider>;
}

export function usePropertyContext(): PropertyContextValue {
  const ctx = useContext(PropertyContext);
  if (!ctx) throw new Error("usePropertyContext must be used within a PropertyProvider");
  return ctx;
}
