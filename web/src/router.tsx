import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { ApiError } from "./lib/api/client";
import { shouldRecheckSession } from "./lib/capabilities/session";

export const getRouter = () => {
  // WP-8A2 — session expiry. A session can end while a page is open
  // (8 h expiry, logout elsewhere, staff terminated -> sessions revoked,
  // WP-1). The first API call that then answers 401 re-checks /auth/me
  // instead of leaving a cached "signed in" state and cached capabilities
  // in place; useRequireAuth sees the 401 and returns the user to the
  // login screen. The auth query's own 401 is excluded (it IS the check),
  // which also rules out an invalidate -> refetch -> 401 loop.
  let queryClient: QueryClient;
  const onUnauthorized = (error: unknown, queryKey?: readonly unknown[]) => {
    if (!shouldRecheckSession(error instanceof ApiError ? error.status : undefined, queryKey)) return;
    void queryClient.invalidateQueries({ queryKey: ["auth", "me"] });
  };
  queryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (error, query) => onUnauthorized(error, query.queryKey) }),
    mutationCache: new MutationCache({ onError: (error) => onUnauthorized(error) }),
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    // Matches vite.config.ts's VITE_BASE_PATH — unset in every real
    // deployment (a real domain owns its whole address, "/"). Only set
    // for a temporary side-by-side preview under a sub-path of an
    // already-live domain.
    basepath: import.meta.env.VITE_BASE_PATH || undefined,
  });

  return router;
};
