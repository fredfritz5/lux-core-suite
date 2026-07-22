import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useGuestLogin } from "@/hooks/use-guest-auth";
import { usePropertyName } from "@/hooks/use-property-name";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/_public/account/login")({
  head: () => ({ meta: [{ title: "Log in — My stay" }, { name: "robots", content: "noindex" }] }),
  component: GuestLogin,
});

function GuestLogin() {
  const propertyName = usePropertyName();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const login = useGuestLogin();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    login.mutate(
      { email, password },
      {
        onSuccess: () => navigate({ to: "/account" }),
        onError: (err) => setError(err instanceof ApiError ? err.message : "Could not log in."),
      },
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} />
      <div className="container-luxe max-w-md pt-40 pb-32">
        <div className="eyebrow">My Stay</div>
        <h1 className="display-2 mt-3">Log in to your account</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Manage your upcoming stays, view your invoices, and more.
        </p>

        <div className="glass-card shadow-card mt-8 p-6">
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="login-email">Email</Label>
              <Input id="login-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="login-password">Password</Label>
              <Input
                id="login-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <button type="submit" className="btn-luxe w-full disabled:opacity-50" disabled={login.isPending}>
              {login.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Log In
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Booked with us before but never set a password?{" "}
          <Link to="/account/register" search={{ phone: "", email: "" }} className="text-primary link-underline">
            Activate your account
          </Link>
        </p>
      </div>
      <SiteFooter propertyName={propertyName} />
    </div>
  );
}
