import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2, Mail } from "lucide-react";
import roomSuite from "@/assets/room-suite.jpg";
import { useGuestRequestPasswordReset } from "@/hooks/use-guest-auth";

export const Route = createFileRoute("/account/forgot-password")({
  head: () => ({
    meta: [
      { title: "Reset your password — Hospitality Core" },
      { name: "description", content: "Reset your guest portal password." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ForgotPasswordPage,
});

function ForgotPasswordPage() {
  const requestReset = useGuestRequestPasswordReset();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // Fires the same way regardless of whether the email matches a real
    // account — see requestGuestPasswordReset's comment on why: the
    // response (and this page's confirmation state) never reveals which.
    requestReset.mutate(email, { onSuccess: () => setSent(true) });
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
            <h1 className="display-lg mt-4">Locked out? Not for long.</h1>
            <p className="mt-4 text-white/70 leading-relaxed">
              Tell us the email on your account and we'll send a reset link.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-background flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden mb-8 font-display text-2xl">
            Hospitality<span className="text-primary">.</span>Core
          </div>
          <div className="eyebrow">Guest Access</div>
          <h2 className="display-md mt-3">Reset your password.</h2>

          {sent ? (
            <p className="mt-6 text-subtle leading-relaxed">
              If an account exists for <span className="text-foreground font-medium">{email}</span>,
              we've sent a password reset link — it expires in 24 hours. Check your inbox (and spam
              folder).
            </p>
          ) : (
            <>
              <p className="mt-3 text-subtle">We'll email you a link to choose a new one.</p>
              <form onSubmit={submit} className="mt-10 grid gap-6">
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
                <button
                  type="submit"
                  disabled={requestReset.isPending}
                  className="btn-primary mt-4 disabled:opacity-50"
                >
                  {requestReset.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Mail className="h-4 w-4" />
                  )}
                  Send reset link
                </button>
              </form>
            </>
          )}

          <div className="mt-10 pt-6 border-t border-hairline text-sm text-subtle flex flex-wrap gap-4">
            <Link to="/account/login" className="link-underline">
              ← Back to sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
