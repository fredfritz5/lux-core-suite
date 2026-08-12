import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { KeyRound, Loader2 } from "lucide-react";
import roomSuite from "@/assets/room-suite.jpg";
import { useGuestRegister } from "@/hooks/use-guest-auth";
import { ApiError } from "@/lib/api/client";

interface RegisterSearch {
  phone: string;
  email: string;
}

export const Route = createFileRoute("/account/register")({
  head: () => ({
    meta: [
      { title: "Activate Your Account — Hospitality Core" },
      { name: "robots", content: "noindex" },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): RegisterSearch => ({
    phone: typeof search.phone === "string" ? search.phone : "",
    email: typeof search.email === "string" ? search.email : "",
  }),
  component: GuestRegisterPage,
});

// Activates portal access on a guest record that already exists — the
// record was created the moment a real booking was made (findOrCreateGuest,
// deduped by phone). There is no path to an account without a prior
// booking, matching the guest-journey architecture: browsing/booking is
// anonymous, an account is issued only after you've actually stayed.
function GuestRegisterPage() {
  const { phone: prefillPhone, email: prefillEmail } = Route.useSearch();
  const navigate = useNavigate();
  const register = useGuestRegister();
  const [phone, setPhone] = useState(prefillPhone);
  const [email, setEmail] = useState(prefillEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    register.mutate(
      { phone, email, password },
      {
        onSuccess: () => navigate({ to: "/account" }),
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not activate your account."),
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
            <h1 className="display-lg mt-4">Manage your stay online.</h1>
            <p className="mt-4 text-white/70 leading-relaxed">
              Enter the phone number you booked with to activate your account.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-background flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8 font-display text-2xl">
            Hospitality<span className="text-primary">.</span>Core
          </div>
          <div className="eyebrow">Activate Account</div>
          <h2 className="display-md mt-3">Almost there.</h2>
          <p className="mt-3 text-subtle">
            Booked with us before? Set a password to manage your stays from here on.
          </p>

          <form onSubmit={submit} className="mt-10 grid gap-6">
            <label className="block border-b border-foreground/60 pb-2">
              <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">
                Phone you booked with
              </span>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                placeholder="2547XXXXXXXX"
              />
            </label>
            <label className="block border-b border-foreground/60 pb-2">
              <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Email</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                placeholder="you@example.com"
              />
            </label>
            <label className="block border-b border-foreground/60 pb-2">
              <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">
                Choose a password
              </span>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                placeholder="••••••••"
              />
            </label>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <button
              type="submit"
              disabled={register.isPending}
              className="btn-primary mt-4 disabled:opacity-50"
            >
              {register.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="h-4 w-4" />
              )}
              Activate account
            </button>
          </form>

          <div className="mt-10 pt-6 border-t border-hairline text-sm text-subtle flex flex-wrap gap-4">
            <Link to="/account/login" className="link-underline">
              Already activated? Sign in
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
