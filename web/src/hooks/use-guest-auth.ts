import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import {
  changeGuestPassword,
  getGuestMe,
  loginGuest,
  logoutGuest,
  registerGuestAccount,
  requestGuestPasswordReset,
  setGuestPasswordFromToken,
  updateGuestProfile,
} from "@/lib/api/guest-auth";
import { ApiError } from "@/lib/api/client";

export const GUEST_AUTH_QUERY_KEY = ["guest-auth", "me"];

export function useGuestAuth() {
  return useQuery({
    queryKey: GUEST_AUTH_QUERY_KEY,
    queryFn: getGuestMe,
    retry: false,
    staleTime: 60_000,
  });
}

export function useGuestLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) => loginGuest(email, password),
    onSuccess: (data) => queryClient.setQueryData(GUEST_AUTH_QUERY_KEY, data),
  });
}

// Consumes a portal-activation link's token — same as login/register, it
// logs the guest straight into a real session on success.
export function useGuestSetPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ token, password }: { token: string; password: string }) =>
      setGuestPasswordFromToken(token, password),
    onSuccess: (data) => queryClient.setQueryData(GUEST_AUTH_QUERY_KEY, data),
  });
}

// Never resolves to "found" or "not found" — the backend always returns the
// same generic message regardless, so there's nothing user-specific to set
// in the cache here, just a plain fire-and-report mutation.
export function useGuestRequestPasswordReset() {
  return useMutation({ mutationFn: requestGuestPasswordReset });
}

export function useGuestRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: registerGuestAccount,
    onSuccess: (data) => queryClient.setQueryData(GUEST_AUTH_QUERY_KEY, data),
  });
}

export function useGuestUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateGuestProfile,
    onSuccess: (data) => queryClient.setQueryData(GUEST_AUTH_QUERY_KEY, data),
  });
}

export function useGuestChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: changeGuestPassword,
    onSuccess: (data) => queryClient.setQueryData(GUEST_AUTH_QUERY_KEY, data),
  });
}

export function useGuestLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: logoutGuest,
    onSuccess: () => {
      queryClient.setQueryData(GUEST_AUTH_QUERY_KEY, undefined);
      navigate({ to: "/account/login" });
    },
  });
}

// Same "redirect only once we know for certain" pattern as useRequireAuth —
// renders null while the check is still in flight so the dashboard never
// flashes real data before we're sure this is a valid guest session.
//
// unavailable (403) is distinct from unauthorized (401): 401 means "log in
// and you'll see this," 403 means "this organization doesn't have
// Accommodation installed/active, so the Guest Self-Service Portal doesn't
// exist here at all" — redirecting to a login form that can never succeed
// would be misleading. Still redirects to /account/login either way (every
// protected /account/* page funnels through here), but account.login.tsx
// reads `unavailable` off the query directly (see useGuestAuth there) to
// show the right message instead of a login form.
export function useRequireGuestAuth() {
  const { data, isLoading, isError, error } = useGuestAuth();
  const navigate = useNavigate();

  const unauthorized = isError && error instanceof ApiError && error.status === 401;
  const unavailable = isError && error instanceof ApiError && error.status === 403;

  useEffect(() => {
    if (unauthorized || unavailable) {
      navigate({ to: "/account/login" });
    }
  }, [unauthorized, unavailable, navigate]);

  return {
    guest: data?.guest,
    isLoading,
    isReady: !isLoading && !unauthorized && !unavailable && Boolean(data),
  };
}
