import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";
import { getMe, login, logout } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import { useRouteAccess } from "@/hooks/use-capabilities";
import type { RouteAccess } from "@/lib/capabilities/route-registry";

export const AUTH_QUERY_KEY = ["auth", "me"];

// WP-8A2 — ROLE_HOME (a fixed role-key -> path map) is gone. Where a user
// lands is decided by lib/capabilities/landing.ts from their effective
// permissions and the business units installed at their branch; see
// lib/post-auth-routing.ts.

export function useAuth() {
  return useQuery({
    queryKey: AUTH_QUERY_KEY,
    queryFn: getMe,
    retry: false,
    staleTime: 60_000,
  });
}

// Login and logout both REMOVE every cached query before the next user's
// data can be read. Without this, a second account signing in on the same
// browser could briefly be served the previous account's cached
// capabilities, business units, property list or page data (stale
// authorization after account switching).
export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) => login(email, password),
    onSuccess: (data) => {
      queryClient.removeQueries();
      queryClient.setQueryData(AUTH_QUERY_KEY, data);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: logout,
    onSettled: () => {
      queryClient.removeQueries();
      navigate({ to: "/dashboard-login" });
    },
  });
}

// Every /dashboard page calls this. It no longer takes a list of role
// names: the page's requirement comes from the central route registry
// (lib/capabilities/route-registry.ts), looked up by the current path, so
// a page cannot drift from the registry and a role label can never grant
// a page.
//
//   - Session gone (401) -> redirect to /dashboard-login (the only
//     redirect; a denial never redirects, so there is no redirect loop).
//   - Still resolving auth, capabilities or installed units -> isLoading.
//   - Not allowed -> isReady stays false, so the page fetches nothing.
//     The /dashboard layout (RouteAccessGate) renders the access-denied
//     state instead of the page in that case.
export function useRequireAuth() {
  const { data, isLoading, isError, error } = useAuth();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const access: RouteAccess = useRouteAccess(pathname);

  const unauthorized = (isError && error instanceof ApiError && error.status === 401) || access.state === "unauthenticated";

  useEffect(() => {
    if (unauthorized) {
      navigate({ to: "/dashboard-login" });
    }
  }, [unauthorized, navigate]);

  return {
    user: data?.user,
    isLoading: isLoading || access.state === "loading",
    isReady: !isLoading && !unauthorized && Boolean(data) && access.state === "allowed",
    access,
  };
}
