import { createFileRoute } from "@tanstack/react-router";
import { Loader2, LogOut } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { useGuestLogout, useRequireGuestAuth } from "@/hooks/use-guest-auth";

export const Route = createFileRoute("/_public/account")({
  head: () => ({ meta: [{ title: "My stay" }, { name: "robots", content: "noindex" }] }),
  component: GuestDashboard,
});

// Phase 1 of the guest portal is just the account itself — logging in,
// activating an account, and landing somewhere real once you're in. Later
// phases replace this body with the actual dashboard content (upcoming/past
// stays, invoices, profile, self-service booking) — this page is the
// foundation those build on, not a placeholder to be thrown away.
function GuestDashboard() {
  const { guest, isLoading, isReady } = useRequireGuestAuth();
  const logout = useGuestLogout();

  if (isLoading || !isReady) {
    return (
      <div className="grid h-96 place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-6 py-16 md:px-10">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-eyebrow text-gold/80">My stay</div>
          <h1 className="mt-2 font-display text-3xl font-medium tracking-tight">Welcome, {guest!.name}</h1>
        </div>
        <PrimaryButton variant="ghost" size="sm" onClick={() => logout.mutate()} disabled={logout.isPending}>
          <LogOut className="h-3.5 w-3.5" /> Log out
        </PrimaryButton>
      </div>

      <GlassPanel className="mt-8 p-6">
        <p className="text-sm text-muted-foreground">
          Your account is active. Upcoming and past stays, invoices, and more are coming to this page next.
        </p>
      </GlassPanel>
    </div>
  );
}
