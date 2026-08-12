import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, UserPlus } from "lucide-react";
import heroLobby from "@/assets/hero-lobby.jpg";
import { useLogin } from "@/hooks/use-auth";
import { registerTenant } from "@/lib/api/tenants";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/portal")({
  head: () => ({
    meta: [
      { title: "Create your account — Hospitality Core" },
      { name: "description", content: "Set up your property on Hospitality Core." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SignupPage,
});

function SignupPage() {
  const navigate = useNavigate();
  const login = useLogin();
  const [propertyName, setPropertyName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const signup = useMutation({
    mutationFn: () =>
      registerTenant({ name: propertyName, ownerEmail: email, ownerPassword: password }),
    onSuccess: () => {
      // Sign them straight in rather than making them retype what they just
      // typed on a separate login screen.
      login.mutate(
        { email, password },
        {
          onSuccess: () => {
            toast.success("Account created — let's set up your property");
            navigate({ to: "/dashboard/properties" });
          },
          onError: () => {
            toast.success("Account created — please sign in");
            navigate({ to: "/dashboard-login" });
          },
        },
      );
    },
    onError: (err: unknown) =>
      setError(
        err instanceof ApiError ? err.message : "Could not create your account. Please try again.",
      ),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!propertyName.trim()) {
      setError("Enter your property or hotel name.");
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
    signup.mutate();
  };

  const busy = signup.isPending || login.isPending;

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
            <div className="eyebrow !text-white/70">Get started</div>
            <h1 className="display-lg mt-4">Your property, running on one platform.</h1>
            <p className="mt-4 text-white/70 leading-relaxed">
              Reservations, front desk, housekeeping, kitchen, laundry, security, and a guest site —
              set up in minutes, ready for staff and guests alike.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-background flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8 font-display text-2xl">
            Hospitality<span className="text-primary">.</span>Core
          </div>
          <div className="eyebrow">Create your account</div>
          <h2 className="display-md mt-3">Set up your property.</h2>
          <p className="mt-3 text-subtle">
            You'll be the owner account — add staff and rooms once you're in.
          </p>

          <form onSubmit={submit} className="mt-10 grid gap-6">
            <label className="block border-b border-foreground/60 pb-2">
              <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">
                Property / hotel name
              </span>
              <input
                required
                value={propertyName}
                onChange={(e) => setPropertyName(e.target.value)}
                className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                placeholder="Baraka Suites"
              />
            </label>
            <label className="block border-b border-foreground/60 pb-2">
              <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Your email</span>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                placeholder="you@property.com"
              />
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="block border-b border-foreground/60 pb-2">
                <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Password</span>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-2 w-full bg-transparent outline-none font-display text-xl"
                  placeholder="••••••••"
                />
              </label>
              <label className="block border-b border-foreground/60 pb-2">
                <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Confirm</span>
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
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <button type="submit" disabled={busy} className="btn-primary mt-4 disabled:opacity-50">
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              Create account
            </button>
          </form>

          <div className="mt-10 pt-6 border-t border-hairline text-sm text-subtle flex flex-wrap gap-4">
            <Link to="/dashboard-login" className="link-underline">
              Already have an account? Sign in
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
