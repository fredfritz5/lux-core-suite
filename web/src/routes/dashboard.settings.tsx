import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Settings, Users } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { DomainModule } from "@/components/website-builder/DomainModule";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCapabilities, useHasDerived } from "@/hooks/use-capabilities";
import { usePropertyContext } from "@/hooks/use-property-context";
import { canPerform } from "@/lib/capabilities/actions";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { getMyTenant, updateEnabledFacilityTypes } from "@/lib/api/tenants";
import { createStaff, listStaff } from "@/lib/api/staff";
import { useNavForRole } from "@/lib/role-nav";
import { roleLabel } from "@/lib/format";
import type { FacilityType, TenantSettings } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/settings")({
  head: () => ({ meta: [{ title: "Settings | Admin" }, { name: "robots", content: "noindex" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { filterPropertyId } = usePropertyContext();
  const portfolioMode = useHasDerived("platform.portfolio") && filterPropertyId === undefined;
  // WP-8A2 — PATCH /tenants/me/domain and /facility-types require `settings`
  // server-side (not the Owner role name); the staff list and "new staff"
  // need `staff`. The page itself opens with either (route registry).
  const capabilities = useCapabilities();
  const canEditSettings = canPerform(capabilities, "settings.edit");
  const canManageStaff = canPerform(capabilities, "staff.provision");
  const queryClient = useQueryClient();

  const staff = useQuery({ queryKey: ["staff"], queryFn: () => listStaff(), enabled: isReady && canManageStaff });
  const tenant = useQuery({ queryKey: ["tenants", "me"], queryFn: getMyTenant, enabled: isReady });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand={portfolioMode ? "Portfolio" : "Hospitality"} role={`${portfolioMode ? "Ownership" : "Branch Admin"} · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Settings className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">{portfolioMode ? "Organization Settings" : "Branch Settings"}</h1>
        </div>
        {canManageStaff && <NewStaffDialog onCreated={() => queryClient.invalidateQueries({ queryKey: ["staff"] })} />}
      </div>
      <p className="mt-2 text-sm text-subtle">Staff accounts and access across your branches.</p>

      <div className="mt-8">
        <Panel title="Guest site">
          {tenant.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : tenant.data ? (
            <div className="p-6">
              <DomainModule tenant={tenant.data} canEditDomain={canEditSettings} />
            </div>
          ) : null}
        </Panel>
      </div>

      <div className="mt-8">
        <Panel title="Facilities you offer">
          {tenant.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : tenant.data ? (
            <div className="p-6">
              <FacilityTypesForm tenant={tenant.data} canEdit={canEditSettings} />
            </div>
          ) : null}
        </Panel>
      </div>

      {canManageStaff && (
      <div className="mt-8">
        <Panel title={`Staff · ${(staff.data ?? []).length}`}>
          {staff.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (staff.data ?? []).length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No staff accounts yet.</p>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                    <th className="px-6 py-3">Name</th>
                    <th className="px-6 py-3">System access</th>
                    <th className="px-6 py-3">Added</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {(staff.data ?? []).map((s) => (
                    <tr key={s.id} className="hover:bg-stone/60 transition">
                      <td className="px-6 py-3 font-medium">{s.fullName}</td>
                      <td className="px-6 py-3">
                        {s.user ? (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                              s.user.role === "OWNER" ? "bg-ink text-white" : "bg-stone text-foreground"
                            }`}
                          >
                            <Users className="h-3 w-3" /> {roleLabel(s.user.role)}
                          </span>
                        ) : (
                          <span className="text-[11px] text-subtle">No login</span>
                        )}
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
      )}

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

const FACILITY_TYPE_LABELS: Record<FacilityType, string> = {
  EVENT_SPACE: "Event space",
  CONFERENCE_ROOM: "Conference room",
  POOL: "Pool",
  GYM: "Gym",
  SPA: "Spa",
  RESTAURANT_TABLE: "Restaurant table",
  OTHER: "Other",
};

// Used to be a Super Admin-only lever (a plan-gating tool, since retired
// along with the rest of that console) — an Owner now turns on whichever
// facility types their own property actually offers, directly. Enabling a
// type here doesn't create anything by itself; the Owner still creates
// the actual Facility (with its price, capacity, etc.) on the Facilities
// page — this just controls which types are even available to pick from.
function FacilityTypesForm({ tenant, canEdit }: { tenant: TenantSettings; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const update = useMutation({
    mutationFn: updateEnabledFacilityTypes,
    onSuccess: (data) => queryClient.setQueryData(["tenants", "me"], data),
    onError: () => toast.error("Could not update facility types."),
  });

  const toggle = (type: FacilityType, enabled: boolean) => {
    const next = enabled
      ? [...tenant.enabledFacilityTypes, type]
      : tenant.enabledFacilityTypes.filter((t) => t !== type);
    update.mutate(next);
  };

  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {(Object.keys(FACILITY_TYPE_LABELS) as FacilityType[]).map((type) => (
        <label key={type} className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={tenant.enabledFacilityTypes.includes(type)}
            disabled={!canEdit || update.isPending}
            onCheckedChange={(v) => toggle(type, Boolean(v))}
          />
          {FACILITY_TYPE_LABELS[type]}
        </label>
      ))}
    </div>
  );
}

// Phase D3.1 — no email/password/role here; a staff member is a complete
// workforce record without a login. Full profile editing and granting
// system access both live on the Owner's dedicated Staff page
// (/dashboard/owner/staff) — this stays a quick add-and-go entry point.
function NewStaffDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [jobTitle, setJobTitle] = useState("");

  const create = useMutation({
    mutationFn: createStaff,
    onSuccess: () => {
      toast.success("Staff member added");
      onCreated();
      setOpen(false);
      setFullName("");
      setJobTitle("");
    },
    onError: () => toast.error("Could not add this staff member."),
  });

  const submit = () => {
    if (!fullName.trim()) {
      toast.error("Enter their full name.");
      return;
    }
    create.mutate({ fullName, jobTitle: jobTitle || undefined });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Add staff member
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Add a staff member</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Most staff never need a login. Manage profiles and grant system access from{" "}
          <span className="font-medium">Portfolio → Staff &amp; Permissions</span>.
        </p>
        <div className="grid gap-4">
          <div>
            <Label>Full name</Label>
            <Input className="mt-1.5" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Maria Njeri" />
          </div>
          <div>
            <Label>Job title (optional)</Label>
            <Input className="mt-1.5" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="Waiter" />
          </div>
          <button onClick={submit} disabled={create.isPending || !fullName.trim()} className="btn-primary mt-2 justify-center disabled:opacity-50">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add staff member"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
