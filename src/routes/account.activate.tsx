import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound, Loader2 } from "lucide-react";
import roomSuite from "@/assets/room-suite.jpg";
import { useGuestSetPassword } from "@/hooks/use-guest-auth";
import { ApiError } from "@/lib/api/client";

interface ActivateSearch {
  token: string;
}

export const Route = createFileRoute("/account/activate")({
  head: () => ({
    meta: [
      { title: "Set up your Guest Portal — Hospitality Core" },
      { name: "description", content: "Set a password to access your stay online." },
      { name: "robots", content: "noindex" },
    ],
  }),
  // ?preview={slug} (also on this link) is captured globally by client.ts —
  // this route only needs to care about its own token param.
  validateSearch: (search: Record<string, unknown>): ActivateSearch => ({
    token: typeof search.token === "string" ? search.token : "",
  }),
  component: ActivatePage,
});

function ActivatePage() {
  const navigate = useNavigate();
  const { token } = Route.useSearch();
  const setPassword = useGuestSetPassword();
  const [password, setPasswordValue] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!token) {
      setError("This link is missing its activation code — ask front desk to resend it.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }
    setPassword.mutate(
      { token, password },
      {
        onSuccess: () => navigate({ to: "/account" }),
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not set your password."),
      },
    );
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative hidden lg:block">
        <img src={roomSuite} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-br from-black/60 to-black/30" />
        <div className="absolute inset-0 p-16 flex flex-col justify-between text-white">
          <Link to="/" className="font-display text-2xl">
            Hospitality<span className="text-primary">.</span>Core
          </Link>
          <div className="max-w-md">
            <div className="eyebrow !text-white/70">Guest Portal</div>
            <h1 className="display-lg mt-4">One step from your stay.</h1>
            <p className="mt-4 text-white/70 leading-relaxed">
              Set a password and you're in — manage your reservation, message reception, and more.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-background flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8 font-display text-2xl">
            Hospitality<span className="text-primary">.</span>Core
          </div>
          <div className="eyebrow">Activate your portal</div>
          <h2 className="display-md mt-3">Set your password.</h2>
          <p className="mt-3 text-subtle">You'll be signed in right after.</p>

          <form onSubmit={submit} className="mt-10 grid gap-6">
            <label className="block border-b border-foreground/60 pb-2">
              <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Password</span>
              <input
                type="password"
                required
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPasswordValue(e.target.value)}
                className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                placeholder="••••••••"
              />
            </label>
            <label className="block border-b border-foreground/60 pb-2">
              <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">
                Confirm password
              </span>
              <input
                type="password"
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                placeholder="••••••••"
              />
            </label>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <button
              type="submit"
              disabled={setPassword.isPending}
              className="btn-primary mt-4 disabled:opacity-50"
            >
              {setPassword.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              Set password &amp; sign in
            </button>
          </form>

          <div className="mt-10 pt-6 border-t border-hairline text-sm text-subtle flex flex-wrap gap-4">
            <Link to="/account/login" className="link-underline">
              Already set your password? Sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
