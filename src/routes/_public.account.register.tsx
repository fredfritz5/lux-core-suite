import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useGuestRegister } from "@/hooks/use-guest-auth";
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
    <div className="mx-auto max-w-md px-6 py-24 md:px-10">
      <div className="text-eyebrow text-gold/80">My stay</div>
      <h1 className="mt-3 font-display text-3xl font-medium tracking-tight text-balance">Activate your account</h1>
      <p className="mt-3 text-sm text-muted-foreground">
        Enter the phone number you booked with, and set a password to manage your stays from here on.
      </p>

      <GlassPanel strong className="mt-8 p-6">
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
          {error && <p className="text-xs text-danger">{error}</p>}
          <PrimaryButton type="submit" variant="emerald" className="w-full" disabled={register.isPending}>
            {register.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Activate account
          </PrimaryButton>
        </form>
      </GlassPanel>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already activated?{" "}
        <Link to="/account/login" className="text-gold hover:underline">
          Log in
        </Link>
      </p>
    </div>
  );
}
