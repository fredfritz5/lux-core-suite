import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { getMe, login, logout } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/client";
import type { UserRole } from "@/lib/api/types";

export const AUTH_QUERY_KEY = ["auth", "me"];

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
    mutationFn: ({ email, password }: { email: string; password: string }) => login(email, password),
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
      navigate({ to: "/login" });
    },
  });
}

// Redirects to /login the moment we know for certain the session is invalid.
// Renders null while that's still being determined so protected pages never
// flash real data before the auth check resolves.
export function useRequireAuth(allowedRoles?: UserRole[]) {
  const { data, isLoading, isError, error } = useAuth();
  const navigate = useNavigate();

  const unauthorized = isError && error instanceof ApiError && error.status === 401;
  const forbidden = Boolean(data && allowedRoles && !allowedRoles.includes(data.user.role));

  useEffect(() => {
    if (unauthorized || forbidden) {
      navigate({ to: "/login" });
    }
  }, [unauthorized, forbidden, navigate]);

  return {
    user: data?.user,
    isLoading,
    isReady: !isLoading && !unauthorized && !forbidden && Boolean(data),
  };
}
