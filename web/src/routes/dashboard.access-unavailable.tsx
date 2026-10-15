import { createFileRoute } from "@tanstack/react-router";
import { Building2, LogOut, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLogout, useRequireAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/dashboard/access-unavailable")({
  head: () => ({
    meta: [
      { title: "Branch Access Required | Razzo Stay" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: BranchAccessUnavailable,
});

function BranchAccessUnavailable() {
  const { user, isLoading, isReady } = useRequireAuth();
  const logout = useLogout();

  if (isLoading || !isReady || !user) return null;

  return (
    <main className="grid min-h-screen place-items-center bg-background px-5 py-10">
      <section className="w-full max-w-lg overflow-hidden rounded-xl border border-hairline bg-card shadow-[var(--shadow-lg)]">
        <div className="bg-[#123D32] px-6 py-7 text-[#F7F2E8] sm:px-8">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-md bg-[#D5AA5A] text-[#123D32]">
              <Building2 className="h-5 w-5" />
            </span>
            <div>
              <div className="font-display text-xl tracking-wide">RAZZO STAY</div>
              <div className="text-[9px] font-semibold uppercase tracking-[0.18em] text-[#E2C182]">Hospitality Platform</div>
            </div>
          </div>
        </div>
        <div className="px-6 py-8 sm:px-8">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-warning-bg text-warning">
            <ShieldAlert className="h-5 w-5" />
          </span>
          <h1 className="mt-5 font-sans text-2xl font-semibold tracking-tight">A branch assignment is required</h1>
          <p className="mt-3 text-sm leading-6 text-subtle">
            Your account is active, but it is not connected to one operational branch. An Owner must assign your staff profile before you can enter the platform.
          </p>
          <p className="mt-4 rounded-md border border-hairline bg-stone/45 px-4 py-3 text-xs text-subtle">
            Signed in as <span className="font-medium text-foreground">{user.email}</span>. No information about other branches has been loaded.
          </p>
          <Button className="mt-6 w-full" variant="outline" onClick={() => logout.mutate()} disabled={logout.isPending}>
            <LogOut className="h-4 w-4" /> Sign out
          </Button>
        </div>
      </section>
    </main>
  );
}
