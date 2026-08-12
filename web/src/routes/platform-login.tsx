import { useState } from "react";
import { createFileRoute, Link, useNavigate, redirect } from "@tanstack/react-router";
import { KeyRound, Loader2 } from "lucide-react";
import heroAerial from "@/assets/hero-aerial.jpg";
import { useSuperLogin } from "@/hooks/use-super-auth";
import { ApiError } from "@/lib/api/client";

// Disabled (2026-07-30) — see platform.tsx for the matching disable on the
// console itself. Kept in the codebase, not deleted.
export const Route = createFileRoute("/platform-login")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
  head: () => ({
    meta: [
      { title: "Platform Sign In — Hospitality Core" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SuperAdminLogin,
});

// A wholly separate identity from staff auth — its own cookie, its own
// backend table, no tenantId at all. Never merged with /staff.
function SuperAdminLogin() {
  const navigate = useNavigate();
  const login = useSuperLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    login.mutate(
      { email, password },
      {
        onSuccess: () => navigate({ to: "/platform" }),
        onError: (err) => setError(err instanceof ApiError ? err.message : "Could not sign in."),
      },
    );
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative hidden lg:block">
        <img src={heroAerial} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-br from-black/70 to-black/40" />
        <div className="absolute inset-0 p-16 flex flex-col justify-between text-white">
          <span className="font-display text-2xl">
            Hospitality<span className="text-primary">.</span>Core
          </span>
          <div className="max-w-md">
            <div className="eyebrow !text-white/70">Platform Console</div>
            <h1 className="display-lg mt-4">Every property, one view.</h1>
            <p className="mt-4 text-white/70 leading-relaxed">
              Internal only — tenant oversight, plans, and facility permissions.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-background flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8 font-display text-2xl">
            Hospitality<span className="text-primary">.</span>Core
          </div>
          <div className="eyebrow">Platform Access</div>
          <h2 className="display-md mt-3">Super Admin.</h2>
          <p className="mt-3 text-subtle">Separate from staff and guest sign-in.</p>

          <form onSubmit={submit} className="mt-10 grid gap-6">
            <label className="block border-b border-foreground/60 pb-2">
              <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                placeholder="you@hospitalitycore.com"
              />
            </label>
            <label className="block border-b border-foreground/60 pb-2">
              <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Password</span>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                placeholder="••••••••"
              />
            </label>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <button
              type="submit"
              disabled={login.isPending}
              className="btn-primary mt-4 disabled:opacity-50"
            >
              {login.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              Sign in
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
