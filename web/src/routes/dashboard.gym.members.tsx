import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Users } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { CardCheckoutDialog } from "@/components/payments/CardCheckoutDialog";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listPlans } from "@/lib/api/gym";
import { deleteMember, listMembers, changeMembershipStatus, sellMembership, activateMembership } from "@/lib/api/gymMembers";
import { listPayments } from "@/lib/api/payments";
import type { GymMembershipStatus } from "@/lib/api/gym";
import { formatDate } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/gym/members")({
  head: () => ({ meta: [{ title: "Members | Gym" }, { name: "robots", content: "noindex" }] }),
  component: MembersPage,
});

const STATUS_LABEL: Record<GymMembershipStatus, string> = {
  PENDING: "Pending",
  ACTIVE: "Active",
  FROZEN: "Frozen",
  EXPIRED: "Expired",
  SUSPENDED: "Suspended",
  CANCELLED: "Cancelled",
};

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

const STATUS_VARIANT: Record<GymMembershipStatus, BadgeVariant> = {
  PENDING: "warning",
  ACTIVE: "success",
  FROZEN: "warning",
  EXPIRED: "error",
  SUSPENDED: "warning",
  CANCELLED: "error",
};

// Mirrors the backend's ALLOWED_TRANSITIONS in gymMemberService.ts exactly
// — kept in sync by hand, since this is only used to decide which buttons
// to show (the backend's own guard is the real enforcement; this just
// avoids ever offering a button that would 409). PENDING's own
// transitions are handled separately below via activateMembership (it
// needs a payment method, not just a bare status flip).
const ALLOWED_TRANSITIONS: Record<GymMembershipStatus, GymMembershipStatus[]> = {
  PENDING: ["CANCELLED"],
  ACTIVE: ["FROZEN", "CANCELLED", "EXPIRED"],
  FROZEN: ["ACTIVE", "CANCELLED"],
  SUSPENDED: ["ACTIVE", "CANCELLED"],
  EXPIRED: ["ACTIVE", "CANCELLED"],
  CANCELLED: [],
};

function MembersPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const plans = useQuery({
    queryKey: ["gym", "membership-plans", filterPropertyId],
    queryFn: listPlans,
    enabled: isReady,
  });
  const members = useQuery({
    queryKey: ["gym", "members", filterPropertyId],
    queryFn: listMembers,
    enabled: isReady,
  });

  const [planId, setPlanId] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [method, setMethod] = useState<"CASH" | "CARD">("CASH");
  // sellMembership creates the member row ACTIVE immediately regardless
  // of payment method (see gymMemberService.sellMembership's own
  // comment), so unlike activateMembership (where member.status stays
  // PENDING until settled) there's no member field that flips once the
  // gateway confirms a brand-new membership's payment. Both mutations
  // share one Payment-ledger poll by paymentId instead, since only one
  // checkout is realistically in flight at a time on this page.
  const [cardCheckout, setCardCheckout] = useState<{ url: string; paymentId: string } | null>(null);
  const cardPayment = useQuery({
    queryKey: ["payments", "gym", filterPropertyId],
    queryFn: () => listPayments(filterPropertyId, { businessUnitId: "gym" }),
    enabled: Boolean(cardCheckout),
  });
  const cardSettled = Boolean(
    cardCheckout && (cardPayment.data ?? []).some((p) => p.id === cardCheckout.paymentId && p.status === "COMPLETED"),
  );

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["gym", "members"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  // Phase D3 — this is Gym's Master POS proof point: selling a
  // membership creates the member row AND records payment through the
  // shared, generalized Payment model in one step (see
  // gymMemberService.sellMembership) — no separate "order" model needed
  // since GymMember is already the domain-shaped transaction record a
  // gym actually sells.
  const create = useMutation({
    mutationFn: () => sellMembership({ planId, fullName, email: email || undefined, phone: phone || undefined, startDate, endDate, method }),
    onSuccess: (data) => {
      if (data.paymentPending && data.checkoutUrl && data.paymentId) {
        setCardCheckout({ url: data.checkoutUrl, paymentId: data.paymentId });
        setFullName("");
        setEmail("");
        setPhone("");
        setStartDate("");
        setEndDate("");
        return;
      }
      toast.success("Membership sold");
      setFullName("");
      setEmail("");
      setPhone("");
      setStartDate("");
      setEndDate("");
      invalidate();
    },
    onError,
  });
  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: GymMembershipStatus }) => changeMembershipStatus(id, status),
    onSuccess: invalidate,
    onError,
  });
  const activate = useMutation({
    mutationFn: ({ id, method }: { id: string; method: "CASH" | "CARD" }) => activateMembership(id, method),
    onSuccess: (data) => {
      if (data.paymentPending && data.checkoutUrl && data.paymentId) {
        setCardCheckout({ url: data.checkoutUrl, paymentId: data.paymentId });
        return;
      }
      toast.success("Membership activated");
      invalidate();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteMember(id),
    onSuccess: () => {
      toast.success("Member removed");
      invalidate();
    },
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const planRows = plans.data ?? [];
  const memberRows = members.data ?? [];

  if (!plans.isLoading && planRows.length === 0) {
    return (
      <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
        <div className="flex items-center gap-3">
          <Users className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Members</h1>
        </div>
        <div className="mt-16 flex flex-col items-center gap-3 border border-hairline bg-card p-16 text-center">
          <p className="text-sm text-subtle">Create a membership plan first. Every member belongs to one.</p>
          <Link to="/dashboard/gym/membership-plans" className="btn-primary mt-2">
            Go to Membership Plans
          </Link>
        </div>
      </OpsShell>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Users className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Members</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Status changes only offer valid next steps: e.g. a cancelled membership can't be reactivated directly.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New member">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!planId || !fullName.trim() || !startDate || !endDate) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Plan</span>
              <select value={planId} onChange={(e) => setPlanId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select a plan</option>
                {planRows.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Full name</span>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Jane Wanjiru" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Email (optional)</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Phone (optional)</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Start date</span>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">End date</span>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
              </label>
            </div>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Payment method</span>
              <select value={method} onChange={(e) => setMethod(e.target.value as "CASH" | "CARD")} className="border border-hairline bg-background px-3 py-2">
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
              </select>
            </label>
            <button
              type="submit"
              disabled={create.isPending || !planId || !fullName.trim() || !startDate || !endDate}
              className="btn-primary justify-center disabled:opacity-50"
            >
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Sell membership
            </button>
          </form>
        </Panel>

        <Panel title="Members">
          {members.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : memberRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No members yet. Add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {memberRows.map((member) => (
                <div key={member.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">
                      {member.fullName}
                      {member.guestId && <span className="ml-1.5 text-[10px] font-normal text-primary" title="Submitted via Guest Portal">· guest request</span>}
                    </div>
                    <div className="text-[11px] text-subtle">
                      {member.plan?.name} · {formatDate(member.startDate, "MMM d, yyyy")} – {formatDate(member.endDate, "MMM d, yyyy")}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={STATUS_VARIANT[member.status]}>
                      {STATUS_LABEL[member.status]}
                    </Badge>
                    {member.status === "PENDING" && (
                      <>
                        <button onClick={() => activate.mutate({ id: member.id, method: "CASH" })} disabled={activate.isPending} className="btn-primary text-xs disabled:opacity-50">
                          Activate (cash)
                        </button>
                        <button onClick={() => activate.mutate({ id: member.id, method: "CARD" })} disabled={activate.isPending} className="btn-ghost text-xs disabled:opacity-50">
                          Activate (card)
                        </button>
                      </>
                    )}
                    {ALLOWED_TRANSITIONS[member.status].map((next) => (
                      <button
                        key={next}
                        onClick={() => setStatus.mutate({ id: member.id, status: next })}
                        className="btn-ghost text-xs"
                      >
                        {STATUS_LABEL[next]}
                      </button>
                    ))}
                    <button onClick={() => remove.mutate(member.id)} className="text-subtle hover:text-destructive">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {cardCheckout && (
        <CardCheckoutDialog
          checkoutUrl={cardCheckout.url}
          settled={cardSettled}
          onPoll={() => {
            cardPayment.refetch();
          }}
          onClose={() => {
            setCardCheckout(null);
            invalidate();
          }}
        />
      )}
    </OpsShell>
  );
}
