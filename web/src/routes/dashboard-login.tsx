import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound, Loader2 } from "lucide-react";
import heroLobby from "@/assets/brand-hero-lobby.jpg";
import { useLogin } from "@/hooks/use-auth";
import { routeAfterAuth } from "@/lib/post-auth-routing";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard-login")({
  head: () => ({
    meta: [
      { title: "Staff Sign In | Razzo Stay" },
      { name: "description", content: "Staff access to the Razzo Stay operations platform." },
      { property: "og:title", content: "Staff Sign In | Razzo Stay" },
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
        onSuccess: async (data) => navigate({ to: await routeAfterAuth(data.user.role) }),
        onError: (err) => setError(err instanceof ApiError ? err.message : "Could not sign in."),
      },
    );
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative hidden lg:block surface-emerald">
        <img src={heroLobby} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
        <div
          className="absolute inset-0"
          style={{ background: "linear-gradient(150deg, rgba(14,42,34,0.94) 0%, rgba(20,80,63,0.65) 100%)" }}
        />
        <div className="absolute inset-0 p-16 flex flex-col justify-between text-[#F6F1E7]">
          <Link to="/" className="font-display text-3xl tracking-wide">RAZZO <span className="text-[#E2C182]">STAY</span></Link>
          <div className="max-w-md">
            <span className="rule-brass block" />
            <div className="mt-5 text-[11px] font-semibold uppercase tracking-[0.24em] text-[#E2C182]">Operations Platform</div>
            <h1 className="display-lg mt-4 uppercase">Sign in to your station.</h1>
            <p className="mt-5 leading-relaxed text-[#DCE7E0]">Front Desk, Housekeeping, Kitchen, Laundry, Security, Admin, Owner. The interface adapts to your role.</p>
          </div>
        </div>
      </div>

      <div className="bg-background flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8 font-display text-3xl tracking-wide">RAZZO <span className="text-gold-dark">STAY</span></div>
          <span className="rule-brass block" />
          <div className="mt-4 text-[11px] font-semibold uppercase tracking-[0.24em] text-gold-dark">Staff Access</div>
          <h2 className="display-lg mt-3 uppercase text-foreground">Welcome back.</h2>
          <p className="mt-3 text-subtle">Please sign in with your operational credentials.</p>

          <form onSubmit={submit} className="mt-10 grid gap-5">
            <label className="block rounded-md border border-input bg-card px-4 py-3 transition-colors focus-within:border-gold">
              <span className="text-[10px] tracking-[0.2em] uppercase text-subtle">Employee email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full bg-transparent text-base text-foreground outline-none"
                placeholder="staff@hospitalitycore.com"
              />
            </label>
            <label className="block rounded-md border border-input bg-card px-4 py-3 transition-colors focus-within:border-gold">
              <span className="text-[10px] tracking-[0.2em] uppercase text-subtle">Password</span>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full bg-transparent text-base text-foreground outline-none"
                placeholder="••••••••"
              />
            </label>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <button
              type="submit"
              disabled={login.isPending}
              className="mt-2 inline-flex h-12 items-center justify-center gap-2 rounded-md bg-primary text-sm font-semibold uppercase tracking-[0.12em] text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
            >
              {login.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
              Sign in
            </button>
          </form>


          <div className="mt-10 pt-6 border-t border-hairline text-sm text-subtle flex flex-wrap gap-4">
            <Link to="/portal" className="link-underline">New business? Create an account</Link>
            <Link to="/" className="link-underline ml-auto">← Public site</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
