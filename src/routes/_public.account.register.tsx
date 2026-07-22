import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useGuestRegister } from "@/hooks/use-guest-auth";
import { usePropertyName } from "@/hooks/use-property-name";
import { ApiError } from "@/lib/api/client";

interface RegisterSearch {
  phone: string;
  email: string;
}

export const Route = createFileRoute("/_public/account/register")({
  head: () => ({ meta: [{ title: "Activate your account — My stay" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): RegisterSearch => ({
    phone: typeof search.phone === "string" ? search.phone : "",
    email: typeof search.email === "string" ? search.email : "",
  }),
  component: GuestRegister,
});

// Activates portal access on a guest record that already exists — you only
// end up here because you've booked with this property before (that's what
// created the record in the first place). Prefilled from the confirmation
// page when reached that way; typed in by hand if reached later.
function GuestRegister() {
  const propertyName = usePropertyName();
  const { phone: prefillPhone, email: prefillEmail } = Route.useSearch();
  const navigate = useNavigate();
  const [phone, setPhone] = useState(prefillPhone);
  const [email, setEmail] = useState(prefillEmail);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  const register = useGuestRegister();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    register.mutate(
      { phone, email, password },
      {
        onSuccess: () => navigate({ to: "/account" }),
        onError: (err) => setError(err instanceof ApiError ? err.message : "Could not activate your account."),
      },
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} />
      <div className="container-luxe max-w-md pt-40 pb-32">
        <div className="eyebrow">My Stay</div>
        <h1 className="display-2 mt-3">Activate your account</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Enter the phone number you booked with, and set a password to manage your stays from here on.
        </p>

        <div className="glass-card shadow-card mt-8 p-6">
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reg-phone">Phone number you booked with</Label>
              <Input id="reg-phone" value={phone} onChange={(e) => setPhone(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reg-email">Email</Label>
              <Input id="reg-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reg-password">Choose a password</Label>
              <Input
                id="reg-password"
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <button type="submit" className="btn-luxe w-full disabled:opacity-50" disabled={register.isPending}>
              {register.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Activate Account
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          Already activated?{" "}
          <Link to="/account/login" className="text-primary link-underline">
            Log in
          </Link>
        </p>
      </div>
      <SiteFooter propertyName={propertyName} />
    </div>
  );
}
