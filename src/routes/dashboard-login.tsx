import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound, Loader2 } from "lucide-react";
import heroLobby from "@/assets/hero-lobby.jpg";
import { useLogin, roleHomePath } from "@/hooks/use-auth";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard-login")({
  head: () => ({
    meta: [
      { title: "Staff Sign In — Hospitality Core" },
      { name: "description", content: "Staff access to the Hospitality Core operations platform." },
      { property: "og:title", content: "Staff Sign In — Hospitality Core" },
      { property: "og:description", content: "Operations. Housekeeping. Front desk." },
    ],
  }),
  component: StaffLogin,
});

function StaffLogin() {
  const navigate = useNavigate();
  const login = useLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    login.mutate(
      { email, password },
      {
        onSuccess: (data) => navigate({ to: roleHomePath(data.user.role) }),
        onError: (err) => setError(err instanceof ApiError ? err.message : "Could not sign in."),
      },
    );
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative hidden lg:block">
        <img src={heroLobby} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-br from-black/60 to-black/30" />
        <div className="absolute inset-0 p-16 flex flex-col justify-between text-white">
          <Link to="/" className="font-display text-2xl">
            Hospitality<span className="text-primary">.</span>Core
          </Link>
          <div className="max-w-md">
            <div className="eyebrow !text-white/70">Operations Platform</div>
            <h1 className="display-lg mt-4">Sign in to your station.</h1>
            <p className="mt-4 text-white/70 leading-relaxed">
              Front Desk, Housekeeping, Kitchen, Laundry, Security, Admin, Owner. The interface
              adapts to your role.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-background flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8 font-display text-2xl">
            Hospitality<span className="text-primary">.</span>Core
          </div>
          <div className="eyebrow">Staff Access</div>
          <h2 className="display-md mt-3">Welcome back.</h2>
          <p className="mt-3 text-subtle">Please sign in with your operational credentials.</p>

          <form onSubmit={submit} className="mt-10 grid gap-6">
            <label className="block border-b border-foreground/60 pb-2">
              <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">
                Employee email
              </span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                placeholder="staff@hospitalitycore.com"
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

          <div className="mt-10 pt-6 border-t border-hairline text-sm text-subtle flex flex-wrap gap-4">
            <Link to="/portal" className="link-underline">
              New property? Create an account
            </Link>
            <Link to="/" className="link-underline ml-auto">
              ← Public site
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
