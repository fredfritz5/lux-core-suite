import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { listProperties } from "@/lib/api/tenants";
import type { Property } from "@/lib/api/types";
import { useAuth } from "@/hooks/use-auth";
import { useCapabilities } from "@/hooks/use-capabilities";
import { hasDerived } from "@/lib/capabilities/model";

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
  const { data: auth } = useAuth();
  const capabilities = useCapabilities();
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: Boolean(auth?.user.id) });
  const [selectedPropertyId, setSelectedPropertyIdState] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    return window.localStorage.getItem(STORAGE_KEY) ?? undefined;
  });

  const list = properties.data ?? [];
  // WP-8A2 — "All properties" is the backend's UNRESTRICTED branch scope,
  // which getUserBranchScope grants only to roles that bypass permission
  // checks. Read from the server-reported capability, not a role name.
  // A stored "ALL" selection never grants anything: the backend ignores a
  // restricted user's requested property and forces their own branch.
  const capabilitiesReady = capabilities.status === "ready";
  const canUsePortfolioScope = hasDerived(capabilities, "platform.portfolio");

  useEffect(() => {
    // Wait for the capability snapshot: deciding "is ALL still valid?"
    // before knowing whether this user has portfolio scope would overwrite
    // an Owner's portfolio selection with the first branch.
    if (list.length === 0 || !capabilitiesReady) return;
    const stillValid =
      (canUsePortfolioScope && selectedPropertyId === ALL_PROPERTIES) ||
      (selectedPropertyId && list.some((p) => p.id === selectedPropertyId));
    if (!stillValid) {
      // Falls back to "All properties" rather than an arbitrary property —
      // this is also what happens the very first time (no saved
      // selection yet) and whenever a previously-selected property has
      // been deleted out from under the current selection.
      const fallback = canUsePortfolioScope ? ALL_PROPERTIES : list[0].id;
      setSelectedPropertyIdState(fallback);
      window.localStorage.setItem(STORAGE_KEY, fallback);
    }
    // Only re-run when the property list itself changes shape — not on
    // every selectedPropertyId change, or picking a property would
    // immediately get overwritten by this same effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.map((p) => p.id).join(","), canUsePortfolioScope, capabilitiesReady]);

  const setSelectedPropertyId = (id: string) => {
    const next = !canUsePortfolioScope && id === ALL_PROPERTIES && list[0] ? list[0].id : id;
    setSelectedPropertyIdState(next);
    window.localStorage.setItem(STORAGE_KEY, next);
  };

  const effectiveSelectedPropertyId =
    !canUsePortfolioScope && selectedPropertyId === ALL_PROPERTIES && list[0]
      ? list[0].id
      : selectedPropertyId;
  const filterPropertyId = effectiveSelectedPropertyId === ALL_PROPERTIES ? undefined : effectiveSelectedPropertyId;

  const value = useMemo(
    () => ({
      properties: list,
      selectedPropertyId: effectiveSelectedPropertyId,
      setSelectedPropertyId,
      filterPropertyId,
      // Still resolving until the capability snapshot is known too — see
      // the effect above.
      isLoading: properties.isLoading || capabilities.status === "loading",
    }),
    [list, effectiveSelectedPropertyId, filterPropertyId, properties.isLoading, capabilities.status],
  );

  return <PropertyContext.Provider value={value}>{children}</PropertyContext.Provider>;
}

export function usePropertyContext(): PropertyContextValue {
  const ctx = useContext(PropertyContext);
  if (!ctx) throw new Error("usePropertyContext must be used within a PropertyProvider");
  return ctx;
}

// For shared components that may render outside /dashboard (e.g. OpsShell
// pieces reused by the Super Admin console): undefined instead of throwing.
export function useOptionalPropertyContext(): PropertyContextValue | undefined {
  return useContext(PropertyContext);
}
