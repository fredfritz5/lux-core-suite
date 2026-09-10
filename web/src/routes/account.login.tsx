import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound, Loader2 } from "lucide-react";
import roomSuite from "@/assets/room-suite.jpg";
import { useGuestAuth, useGuestLogin } from "@/hooks/use-guest-auth";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/account/login")({
  head: () => ({
    meta: [
      { title: "Guest Sign In | Razzo Stay" },
      { name: "description", content: "Sign in to manage your stay." },
    ],
  }),
  component: GuestLoginPage,
});

function GuestLoginPage() {
  const navigate = useNavigate();
  const login = useGuestLogin();
  // A plain GET /guest-auth/me on mount — for a normal logged-out guest at
  // a hotel this 401s (expected, ignored below). A 403 means this
  // organization doesn't have Accommodation installed/active at all, so
  // the login form itself would never be able to succeed — better to say
  // that plainly than let someone type a password into a form that can't
  // work. Deliberately not useRequireGuestAuth here (that redirects to
  // this exact page — a loop).
  const { error: meError } = useGuestAuth();
  const unavailable = meError instanceof ApiError && meError.status === 403;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    login.mutate(
      { email, password },
      {
        onSuccess: () => navigate({ to: "/account" }),
        onError: (err) => setError(err instanceof ApiError ? err.message : "Could not sign in."),
      },
    );
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="relative hidden lg:block">
        <img src={roomSuite} alt="" className="absolute inset-0 h-full w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-br from-[#0E2A22]/85 via-[#0E2A22]/55 to-[#14503F]/45" />
        <div className="absolute inset-0 p-16 flex flex-col justify-between text-white">
          <Link to="/" className="font-display text-2xl tracking-wide">Razzo <span className="text-[#E2C182]">Stay</span></Link>
          <div className="max-w-md">
            <div className="eyebrow !text-[#E2C182]">Guest Portal</div>
            <h1 className="display-lg mt-4"><span className="block rule-brass w-20 mb-6" />Your stay, at a glance.</h1>
            <p className="mt-4 text-white/70 leading-relaxed">Upcoming reservations, invoices, and facility bookings, all in one place.</p>
          </div>
        </div>
      </div>

      <div className="bg-background flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8 font-display text-2xl">Razzo <span className="text-primary">Stay</span></div>
          {unavailable ? (
            <>
              <div className="eyebrow">Guest Access</div>
              <h2 className="display-md mt-3">No self-service portal here.</h2>
              <p className="mt-3 text-subtle">
                This property doesn't offer a guest self-service portal. If you're looking for a specific booking or
                service, please contact them directly.
              </p>
              <Link to="/" className="btn-ghost mt-8 inline-flex">← Back to the public site</Link>
            </>
          ) : (
            <>
              <div className="eyebrow">Guest Access</div>
              <h2 className="display-md mt-3">Welcome back.</h2>
              <p className="mt-3 text-subtle">Sign in to manage your reservations.</p>

              <form onSubmit={submit} className="mt-10 grid gap-6">
                <label className="block border-b border-foreground/25 focus-within:border-primary transition-colors pb-2">
                  <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Email</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-2 w-full bg-transparent outline-none text-lg tracking-normal"
                    placeholder="you@example.com"
                  />
                </label>
                <label className="block border-b border-foreground/25 focus-within:border-primary transition-colors pb-2">
                  <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Password</span>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-2 w-full bg-transparent outline-none text-lg tracking-normal"
                    placeholder="••••••••"
                  />
                </label>
                {error && <p className="text-sm text-destructive">{error}</p>}
                <div className="flex items-center justify-between -mt-2">
                  <Link to="/account/forgot-password" className="link-underline text-xs text-subtle">Forgot password?</Link>
                </div>
                <button type="submit" disabled={login.isPending} className="btn-primary mt-4 disabled:opacity-50">
                  {login.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  Sign in
                </button>
              </form>

              <div className="mt-10 pt-6 border-t border-hairline text-sm text-subtle flex flex-wrap gap-4">
                <Link to="/account/register" search={{ phone: "", email: "" }} className="link-underline">Booked before? Activate your account</Link>
                <Link to="/" className="link-underline ml-auto">← Public site</Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
