import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Copy, ExternalLink, Loader2, Plus, Settings, Users } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { useRequireAuth } from "@/hooks/use-auth";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api/client";
import { createStaff, getMyTenant, listStaff, updateTenantDomain } from "@/lib/api/tenants";
import { getNavForRole } from "@/lib/role-nav";
import { roleLabel } from "@/lib/format";
import type { TenantSettings, UserRole } from "@/lib/api/types";

export const Route = createFileRoute("/admin/settings")({
  head: () => ({ meta: [{ title: "Settings — Admin" }, { name: "robots", content: "noindex" }] }),
  component: SettingsPage,
});

const ASSIGNABLE_ROLES: UserRole[] = ["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"];

function SettingsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const queryClient = useQueryClient();

  const staff = useQuery({ queryKey: ["staff"], queryFn: listStaff, enabled: isReady });
  const tenant = useQuery({ queryKey: ["tenants", "me"], queryFn: getMyTenant, enabled: isReady });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Property Admin · ${user!.email}`} items={getNavForRole(user!.role)}>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Settings className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Settings</h1>
        </div>
        <NewStaffDialog onCreated={() => queryClient.invalidateQueries({ queryKey: ["staff"] })} />
      </div>
      <p className="mt-2 text-sm text-subtle">Staff accounts and access across your properties.</p>

      <div className="mt-8">
        <Panel title="Guest site">
          {tenant.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : tenant.data ? (
            <GuestSitePanel tenant={tenant.data} canEditDomain={user!.role === "OWNER"} />
          ) : null}
        </Panel>
      </div>

      <div className="mt-8">
        <Panel title={`Staff · ${(staff.data ?? []).length}`}>
          {staff.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (staff.data ?? []).length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No staff accounts yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                    <th className="px-6 py-3">Email</th>
                    <th className="px-6 py-3">Role</th>
                    <th className="px-6 py-3">Added</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {(staff.data ?? []).map((s) => (
                    <tr key={s.id} className="hover:bg-stone/60 transition">
                      <td className="px-6 py-3 font-medium">{s.email}</td>
                      <td className="px-6 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                            s.role === "OWNER" ? "bg-ink text-white" : "bg-stone text-foreground"
                          }`}
                        >
                          <Users className="h-3 w-3" /> {roleLabel(s.role)}
                        </span>
                      </td>
                      <td className="px-6 py-3 text-subtle">{new Date(s.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-8">
        <Panel title="Photo gallery">
          <div className="p-6">
            <p className="text-sm text-subtle mb-4">
              These photos appear on your public site's Gallery page. Room and facility photos are managed from
              their own Properties/Facilities pages instead.
            </p>
            <MediaUploader category="GALLERY" label="Gallery photos" />
          </div>
        </Panel>
      </div>
    </OpsShell>
  );
}

// Every tenant gets a working, shareable guest-site link the instant they
// sign up — no DNS, no waiting. It's the exact same guest booking site
// (Rooms/Facilities/Book/etc.) as a real connected domain would show; only
// how the backend figures out "which hotel is this" differs (a `?preview=`
// query param resolved by shared/http/publicTenant.ts, vs. the real domain
// below). A real domain is the eventual upgrade once the owner actually
// owns and points one — optional, not required to have a working link today.
function GuestSitePanel({ tenant, canEditDomain }: { tenant: TenantSettings; canEditDomain: boolean }) {
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [domainInput, setDomainInput] = useState(tenant.domain ?? "");

  const previewLink =
    typeof window !== "undefined" ? `${window.location.origin}/?preview=${tenant.slug}` : "";
  const liveLink = tenant.domain ? `https://${tenant.domain}` : null;

  const copyLink = async () => {
    await navigator.clipboard.writeText(previewLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const saveDomain = useMutation({
    mutationFn: () => updateTenantDomain(domainInput.trim()),
    onSuccess: () => {
      toast.success("Domain connected");
      queryClient.invalidateQueries({ queryKey: ["tenants", "me"] });
    },
    onError: (error: unknown) =>
      toast.error(
        error instanceof ApiError ? error.message : "Could not connect that domain. Please try again.",
      ),
  });

  return (
    <div className="p-6 grid gap-6">
      <div>
        <div className="text-[11px] uppercase tracking-widest text-subtle">
          {liveLink ? "Live guest site" : "Preview link"}
        </div>
        <p className="mt-1 text-sm text-subtle">
          {liveLink
            ? "Guests reach your site at your connected domain. The preview link below still works too."
            : "Works right now, with no setup — share it with guests until you connect your own domain."}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="flex-1 min-w-0 truncate border border-hairline bg-stone/40 px-3 py-2 text-sm">
            {liveLink ?? previewLink}
          </code>
          <button onClick={copyLink} className="btn-ghost text-xs" type="button">
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <a href={liveLink ?? previewLink} target="_blank" rel="noreferrer" className="btn-ghost text-xs">
            <ExternalLink className="h-3.5 w-3.5" /> Open
          </a>
        </div>
      </div>

      <div className="border-t border-hairline pt-6">
        <Label>Your own domain (optional)</Label>
        <p className="mt-1 text-sm text-subtle">
          Point your domain's DNS at this platform, then enter it here to serve your guest site there instead
          of the preview link.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Input
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder="yourhotel.co.ke"
            disabled={!canEditDomain}
            className="max-w-xs"
          />
          {canEditDomain && (
            <button
              onClick={() => saveDomain.mutate()}
              disabled={saveDomain.isPending || !domainInput.trim()}
              className="btn-primary text-sm"
              type="button"
            >
              {saveDomain.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
            </button>
          )}
        </div>
        {!canEditDomain && <p className="mt-2 text-xs text-subtle">Only an Owner can change the connected domain.</p>}
      </div>
    </div>
  );
}

function NewStaffDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("FRONT_DESK");

  const create = useMutation({
    mutationFn: createStaff,
    onSuccess: () => {
      toast.success("Staff account created");
      onCreated();
      setOpen(false);
      setEmail("");
      setPassword("");
      setRole("FRONT_DESK");
    },
    onError: (error: unknown) =>
      toast.error(
        error instanceof ApiError && error.status === 409
          ? "A user with this email already exists"
          : "Could not create the staff account.",
      ),
  });

  const submit = () => {
    if (!/.+@.+\..+/.test(email)) {
      toast.error("Enter a valid email.");
      return;
    }
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    create.mutate({ email, password, role });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New staff account
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New staff account</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">They'll sign in with this email and password at the same login page you use.</p>
        <div className="grid gap-4">
          <div>
            <Label>Email</Label>
            <Input type="email" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <Label>Temporary password</Label>
            <Input type="password" className="mt-1.5" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div>
            <Label>Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as UserRole)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ASSIGNABLE_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {roleLabel(r)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create account"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
