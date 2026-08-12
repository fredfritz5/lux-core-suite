import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { getSuperAdminMe, superAdminLogin, superAdminLogout } from "@/lib/api/super-admin";
import { ApiError } from "@/lib/api/client";

// Deliberately separate from useAuth()/AUTH_QUERY_KEY — a super-admin
// session is a completely different identity (its own cookie, its own
// backend table, no tenantId at all), not "staff auth with a bigger role."
export const SUPER_AUTH_QUERY_KEY = ["super-auth", "me"];

export function useSuperAuth() {
  return useQuery({
    queryKey: SUPER_AUTH_QUERY_KEY,
    queryFn: getSuperAdminMe,
    retry: false,
    staleTime: 60_000,
  });
}

export function useSuperLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      superAdminLogin(email, password),
    onSuccess: (data) => {
      queryClient.setQueryData(SUPER_AUTH_QUERY_KEY, data);
    },
  });
}

export function useSuperLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: superAdminLogout,
    onSuccess: () => {
      queryClient.setQueryData(SUPER_AUTH_QUERY_KEY, undefined);
      navigate({ to: "/platform-login" });
    },
  });
}

export function useRequireSuperAuth() {
  const { data, isLoading, isError, error } = useSuperAuth();
  const navigate = useNavigate();

  const unauthorized = isError && error instanceof ApiError && error.status === 401;

  useEffect(() => {
    if (unauthorized) {
      navigate({ to: "/platform-login" });
    }
  }, [unauthorized, navigate]);

  return {
    superAdmin: data?.superAdmin,
    isLoading,
    isReady: !isLoading && !unauthorized && Boolean(data),
  };
}
