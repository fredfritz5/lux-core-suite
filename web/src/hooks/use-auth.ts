import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { getMe, login, logout } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import type { UserRole } from "@/lib/api/types";

export const AUTH_QUERY_KEY = ["auth", "me"];

// Every staff role's real home, per the role flow: Front Desk → Front
// Desk Dashboard, Housekeeping → Housekeeping, Kitchen → Kitchen,
// Laundry → Laundry, Security → Security, GM → Dashboard, Owner → Owner
// Dashboard. The staff login page (/dashboard-login) is shared by every
// role — this is what decides where each one actually lands afterward.
const ROLE_HOME: Record<UserRole, string> = {
  OWNER: "/dashboard/owner",
  GM: "/dashboard",
  FRONT_DESK: "/dashboard/frontdesk",
  HOUSEKEEPING: "/dashboard/housekeeping",
  KITCHEN: "/dashboard/kitchen",
  LAUNDRY: "/dashboard/laundry",
  SECURITY: "/dashboard/security",
  ACCOUNTING: "/dashboard",
  AI_SERVICE: "/dashboard",
};

export function roleHomePath(role: UserRole): string {
  return ROLE_HOME[role];
}

export function useAuth() {
  return useQuery({
    queryKey: AUTH_QUERY_KEY,
    queryFn: getMe,
    retry: false,
    staleTime: 60_000,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      login(email, password),
    onSuccess: (data) => {
      queryClient.setQueryData(AUTH_QUERY_KEY, data);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: logout,
    onSuccess: () => {
      queryClient.setQueryData(AUTH_QUERY_KEY, undefined);
      navigate({ to: "/dashboard-login" });
    },
  });
}

// Redirects to /dashboard-login the moment we know for certain the session is
// invalid. Renders null while that's still being determined so protected
// pages never flash real data before the auth check resolves.
export function useRequireAuth(allowedRoles?: UserRole[]) {
  const { data, isLoading, isError, error } = useAuth();
  const navigate = useNavigate();

  const unauthorized = isError && error instanceof ApiError && error.status === 401;
  const forbidden = Boolean(data && allowedRoles && !allowedRoles.includes(data.user.role));

  useEffect(() => {
    if (unauthorized || forbidden) {
      navigate({ to: "/dashboard-login" });
    }
  }, [unauthorized, forbidden, navigate]);

  return {
    user: data?.user,
    isLoading,
    isReady: !isLoading && !unauthorized && !forbidden && Boolean(data),
  };
}
