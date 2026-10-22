import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useOptionalPropertyContext } from "@/hooks/use-property-context";
import { ApiError } from "@/lib/api/client";
import { getPermissionCatalog } from "@/lib/api/permissions";
import { getMyBusinessUnits, type BusinessUnitSummary } from "@/lib/api/businessUnits";
import { getAccommodationModels, accommodationKeys } from "@/lib/api/accommodation";
import {
  canAny,
  evaluateRequirement,
  hasDerived,
  type CapabilitySnapshot,
  type DerivedCapability,
  type Requirement,
} from "@/lib/capabilities/model";
import { capabilityQueryKey, deriveSnapshot } from "@/lib/capabilities/session";
import { evaluateRouteAccess, type AccessContext, type RouteAccess } from "@/lib/capabilities/route-registry";
import { resolveLanding } from "@/lib/capabilities/landing";

// WP-8A2 — the ONE place the frontend loads "what can the signed-in user
// do". Every page guard, nav entry, landing decision and action-level
// control reads from here; nothing reads a role name to decide authority.
//
// Freshness and staleness rules:
//   - keyed by the signed-in user's id, so a different account on the same
//     browser can never be served the previous account's capabilities (the
//     whole query cache is also cleared on login and logout — use-auth.ts);
//   - staleTime 30 s, matching the backend's own 30 s permission cache, and
//     refetched on window focus, so an Owner's grid change reaches open
//     sessions without a reload (the grid also invalidates this key);
//   - a 401 means the session is gone: status "unauthenticated", never a
//     stale "ready" snapshot;
//   - any other failure is status "error": fail closed (nothing allowed),
//     with a retry offered by the access-denied screen.
export const CAPABILITIES_QUERY_KEY = ["capabilities"] as const;

function errorStatus(error: unknown): number | null {
  return error instanceof ApiError ? error.status : null;
}

export function useCapabilities(): CapabilitySnapshot {
  const auth = useAuth();
  const userId = auth.data?.user.id;

  const catalog = useQuery({
    queryKey: capabilityQueryKey(userId),
    queryFn: getPermissionCatalog,
    enabled: Boolean(userId),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    retry: (failureCount, error) => !(error instanceof ApiError && error.status < 500) && failureCount < 2,
  });

  return useMemo(
    () =>
      deriveSnapshot({
        authLoading: auth.isLoading,
        authErrorStatus: auth.isError ? (errorStatus(auth.error) ?? 0) : null,
        userId,
        authRole: auth.data?.user.role,
        catalogErrorStatus: catalog.isError ? errorStatus(catalog.error) : undefined,
        catalogData: catalog.data,
      }),
    [auth.isLoading, auth.isError, auth.error, userId, auth.data?.user.role, catalog.isError, catalog.error, catalog.data],
  );
}

export function useCan(requirement: Requirement): boolean {
  const snapshot = useCapabilities();
  return evaluateRequirement(snapshot, requirement).allowed;
}

export function useCanAny(...keys: string[]): boolean {
  return canAny(useCapabilities(), keys);
}

export function useHasDerived(capability: DerivedCapability): boolean {
  return hasDerived(useCapabilities(), capability);
}

// Business units active + entitled for the CURRENT property context — the
// same list the backend's requireBusinessUnit would accept (GET
// /my-business-units mirrors it). Shares the query key the nav already used.
export function useActiveBusinessUnits(): { units: BusinessUnitSummary[] | null; isLoading: boolean } {
  const auth = useAuth();
  const property = useOptionalPropertyContext();
  const filterPropertyId = property?.filterPropertyId;
  const propertyResolving = property ? property.isLoading || (property.selectedPropertyId === undefined && property.properties.length > 0) : false;
  const query = useQuery({
    queryKey: ["my-business-units", filterPropertyId ?? "all"],
    queryFn: () => getMyBusinessUnits(filterPropertyId),
    enabled: Boolean(auth.data?.user.id) && !propertyResolving,
  });
  if (propertyResolving) return { units: null, isLoading: true };
  // Fail closed: if the server refuses to say what is installed here (e.g.
  // a branch-less user in a multi-branch tenant gets 403), nothing counts
  // as installed — the page shows a denial, never an endless spinner.
  if (query.isError) return { units: [], isLoading: false };
  if (!query.data) return { units: null, isLoading: query.isLoading };
  return { units: query.data, isLoading: false };
}

export function useAccessContext(): AccessContext {
  const snapshot = useCapabilities();
  const auth = useAuth();
  const property = useOptionalPropertyContext();
  const { units } = useActiveBusinessUnits();
  const propertyId = property?.filterPropertyId;
  const accommodationInstalled = units?.some((u) => u.id === "accommodation") ?? false;
  const modelQuery = useQuery({
    queryKey: accommodationKeys.models(propertyId ?? ""),
    queryFn: () => getAccommodationModels(propertyId!),
    enabled: Boolean(auth.data?.user.id && propertyId && accommodationInstalled),
    staleTime: 30_000,
  });
  const activeAccommodationModels = !propertyId || units === null
    ? null
    : !accommodationInstalled
      ? new Set<string>()
      : modelQuery.data
        ? new Set<string>(modelQuery.data.effective.active)
        : null;
  return useMemo(
    () => ({
      activeUnits: units ? new Set(units.map((u) => u.id)) : null,
      propertySelected: Boolean(propertyId),
      canSelectBranch: snapshot.bypass && (property?.properties.length ?? 0) > 1,
      activeAccommodationModels,
      accommodationModelsError: Boolean(modelQuery.isError),
    }),
    [units, propertyId, property?.properties.length, snapshot.bypass, activeAccommodationModels, modelQuery.isError],
  );
}

export function useRouteAccess(pathname: string): RouteAccess {
  const snapshot = useCapabilities();
  const context = useAccessContext();
  return evaluateRouteAccess(pathname, snapshot, context);
}

// Where this user should land right now (for "Go to my workspace" on an
// access-denied screen). null while anything is still loading.
export function useLandingPath(): string | null {
  const snapshot = useCapabilities();
  const context = useAccessContext();
  if (snapshot.status !== "ready" || context.activeUnits === null) return null;
  return resolveLanding(snapshot, context);
}
