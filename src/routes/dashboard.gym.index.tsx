import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Dumbbell, Loader2 } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { getGymDashboard } from "@/lib/api/gym";
import type { GymMembershipStatus } from "@/lib/api/gym";

export const Route = createFileRoute("/dashboard/gym/")({
  head: () => ({ meta: [{ title: "Gym Dashboard — Admin" }, { name: "robots", content: "noindex" }] }),
  component: GymDashboardPage,
});

const STATUS_LABEL: Record<GymMembershipStatus, string> = {
  PENDING: "Pending",
  ACTIVE: "Active",
  FROZEN: "Frozen",
  EXPIRED: "Expired",
  SUSPENDED: "Suspended",
  CANCELLED: "Cancelled",
};

const STATUS_TONE: Record<GymMembershipStatus, string> = {
  PENDING: "bg-sky-500/15 text-sky-600",
  ACTIVE: "bg-primary text-primary-foreground",
  FROZEN: "bg-violet-500/15 text-violet-600",
  EXPIRED: "bg-subtle/20 text-subtle",
  SUSPENDED: "bg-amber-500/15 text-amber-600",
  CANCELLED: "bg-destructive/15 text-destructive",
};

function GymDashboardPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const stats = useQuery({ queryKey: ["gym", "dashboard", filterPropertyId], queryFn: getGymDashboard, enabled: isReady });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const data = stats.data;

  return (
    <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Dumbbell className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Gym Dashboard</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        What's happening at your gym right now — membership plans, members, trainers, fitness areas, and equipment, at a glance.
      </p>

      {stats.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 md:grid-cols-4">
            <StatCard label="Membership plans" value={String(data.planCount)} tone="primary" />
            <StatCard label="Members" value={String(data.memberCount)} tone="dark" />
            <StatCard label="Trainers" value={String(data.trainerCount)} tone="dark" />
            <StatCard label="Fitness areas" value={String(data.fitnessAreaCount)} sub={`${data.equipmentCount} equipment items`} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Member status">
              {data.memberCount === 0 ? (
                <div className="p-8 text-center text-sm text-subtle">
                  No members yet.{" "}
                  <Link to="/dashboard/gym/members" className="link-underline text-foreground">
                    Add your first member
                  </Link>
                  .
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 p-6 sm:grid-cols-4">
                  {(Object.keys(STATUS_LABEL) as GymMembershipStatus[]).map((status) => (
                    <div key={status} className="border border-hairline p-4 text-center">
                      <span className={`inline-block px-2 py-0.5 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[status]}`}>
                        {STATUS_LABEL[status]}
                      </span>
                      <div className="mt-2 font-sans text-2xl font-semibold tabular-nums">{data.memberStatusCounts[status]}</div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Get set up">
              <div className="grid gap-3 p-6 text-sm">
                <Link to="/dashboard/gym/membership-plans" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Create membership plans
                </Link>
                <Link to="/dashboard/gym/trainers" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Add trainers
                </Link>
                <Link to="/dashboard/gym/fitness-areas" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Set up fitness areas
                </Link>
                <Link to="/dashboard/gym/equipment" className="flex items-center gap-3 border border-hairline p-4 hover:bg-stone/60 transition">
                  Log equipment
                </Link>
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
