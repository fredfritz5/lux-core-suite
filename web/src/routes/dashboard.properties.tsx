import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { DoorOpen, Loader2, Lock, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCapabilities, useHasDerived } from "@/hooks/use-capabilities";
import { canPerform } from "@/lib/capabilities/actions";
import { usePropertyContext } from "@/hooks/use-property-context";
import { ApiError } from "@/lib/api/client";
import { createProperty, deleteProperty, listProperties, updateProperty } from "@/lib/api/tenants";
import { getBusinessUnitCatalog, getMyBusinessUnits, installBusinessUnit, type BusinessUnitSummary } from "@/lib/api/businessUnits";
import { getMySubscription } from "@/lib/api/subscriptions";
import { bucketBusinessUnits } from "@/lib/business-unit-buckets";
import type { Property } from "@/lib/api/types";
import { useNavForRole } from "@/lib/role-nav";
import { landingForBranch } from "@/lib/post-auth-routing";

export const Route = createFileRoute("/dashboard/properties")({
  head: () => ({ meta: [{ title: "Branches | Admin" }, { name: "robots", content: "noindex" }] }),
  // PropertyProvider now wraps the whole /dashboard tree (dashboard.tsx,
  // Phase C) — no local wrap needed here anymore.
  component: () => <PropertiesPage />,
});

function NewPropertyForm({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const create = useMutation({
    mutationFn: () => createProperty({ name, address: address || undefined, phone: phone || undefined, email }),
    onSuccess: () => {
      toast.success("Branch created");
      setName("");
      setAddress("");
      setPhone("");
      setEmail("");
      onCreated();
    },
    // Shows the server's reason (e.g. the plan's branch limit) instead of a generic failure.
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not create the branch."),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && email.trim()) create.mutate();
      }}
      className="grid gap-3"
    >
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="New property name"
        className="border-b border-foreground/60 bg-transparent px-1 py-2 outline-none font-semibold text-lg"
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Address (optional)"
          className="border border-hairline bg-background px-3 py-2 text-sm"
        />
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Phone (optional)"
          className="border border-hairline bg-background px-3 py-2 text-sm"
        />
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email"
          className="border border-hairline bg-background px-3 py-2 text-sm"
        />
      </div>
      <button type="submit" disabled={!name.trim() || !email.trim() || create.isPending} className="btn-primary justify-self-start disabled:opacity-50">
        {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
        Add property
      </button>
    </form>
  );
}

// P1-A — edit a branch's details (PATCH /properties/:id, `properties`;
// own branch only for restricted users, server-enforced; audited as
// property.updated with masked contact details).
function EditPropertyButton({ property }: { property: Property }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(property.name);
  const [address, setAddress] = useState(property.address ?? "");
  const [phone, setPhone] = useState(property.phone ?? "");
  const [email, setEmail] = useState(property.email ?? "");
  const save = useMutation({
    mutationFn: () =>
      updateProperty(property.id, {
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim(),
        ...(email.trim() ? { email: email.trim() } : {}),
      }),
    onSuccess: () => {
      toast.success("Branch details saved");
      queryClient.invalidateQueries({ queryKey: ["properties"] });
      setOpen(false);
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not save the branch details."),
  });
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-subtle hover:text-foreground" aria-label={`Edit ${property.name}`}>
        <Pencil className="h-4 w-4" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-sans">Edit branch</DialogTitle>
            <DialogDescription>Changes are recorded in the audit log.</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return void toast.error("A branch needs a name.");
              if (email.trim() && !/.+@.+\..+/.test(email.trim())) return void toast.error("Enter a valid email.");
              save.mutate();
            }}
          >
            <Label htmlFor={`pn-${property.id}`}>Name</Label>
            <Input id={`pn-${property.id}`} value={name} onChange={(e) => setName(e.target.value)} />
            <Label htmlFor={`pa-${property.id}`}>Address</Label>
            <Input id={`pa-${property.id}`} value={address} onChange={(e) => setAddress(e.target.value)} />
            <Label htmlFor={`pp-${property.id}`}>Phone</Label>
            <Input id={`pp-${property.id}`} value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Label htmlFor={`pe-${property.id}`}>Email</Label>
            <Input id={`pe-${property.id}`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button type="submit" disabled={save.isPending} className="btn-primary mt-2 justify-center">
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

function DeletePropertyButton({ propertyId, propertyName, onDeleted }: { propertyId: string; propertyName: string; onDeleted: () => void }) {
  const remove = useMutation({
    mutationFn: () => deleteProperty(propertyId),
    onSuccess: () => {
      toast.success(`${propertyName} deleted`);
      onDeleted();
    },
    onError: (error: unknown) =>
      toast.error(error instanceof ApiError ? error.message : "Could not delete this property."),
  });

  return (
    <AlertDialog>
      <AlertDialogTrigger className="text-subtle hover:text-destructive">
        <Trash2 className="h-4 w-4" />
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {propertyName}?</AlertDialogTitle>
          <AlertDialogDescription>
            This only succeeds if the branch has never had reservations, orders, payments, staff or other real records; otherwise
            deletion is refused and nothing changes (deactivate it instead). This can't be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => remove.mutate()} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
            {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// Per-branch Active / Available / Locked (Phase D2.5 §17) — a branch's
// own installs (property-scoped getMyBusinessUnits) against the tenant's
// full catalog and entitlements (both tenant-wide, fetched once by the
// parent page and passed down). "Activate" reuses installBusinessUnit
// exactly as dashboard.subscription.tsx's own Activate button does —
// already property-scoped, already entitlement-checked server-side.
function BranchBusinessUnits({
  propertyId,
  catalog,
  entitledIds,
}: {
  propertyId: string;
  catalog: BusinessUnitSummary[];
  entitledIds: Set<string> | null;
}) {
  const queryClient = useQueryClient();
  // WP-8A2 — activation is POST /business-units/:id/install ->
  // business_units_manage; without it, available units are listed, not offered.
  const canInstallUnits = canPerform(useCapabilities(), "businessUnits.install");
  const activeUnits = useQuery({
    queryKey: ["my-business-units", propertyId],
    queryFn: () => getMyBusinessUnits(propertyId),
  });

  const activate = useMutation({
    mutationFn: (businessUnitId: string) => installBusinessUnit(businessUnitId, propertyId),
    onSuccess: (_data, businessUnitId) => {
      const unit = catalog.find((u) => u.id === businessUnitId);
      toast.success(`${unit?.name ?? "Business Unit"} activated`);
      queryClient.invalidateQueries({ queryKey: ["my-business-units", propertyId] });
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError && error.message === "upgrade_required") {
        toast.error("Your current plan doesn't include this Business Unit. Upgrade to activate it.");
        return;
      }
      toast.error(error instanceof ApiError ? error.message : "Could not activate this Business Unit.");
    },
  });

  if (activeUnits.isLoading) {
    return (
      <div className="px-6 pb-4">
        <Loader2 className="h-4 w-4 animate-spin text-subtle" />
      </div>
    );
  }

  const activeIds = new Set((activeUnits.data ?? []).map((u) => u.id));
  const { active, available, locked } = bucketBusinessUnits(catalog, activeIds, entitledIds);

  return (
    <div className="px-6 pb-4 flex flex-wrap items-center gap-1.5">
      {active.map((u) => (
        <span key={u.id} className="px-2 py-0.5 text-[11px] bg-primary/15 text-primary">
          {u.name}
        </span>
      ))}
      {canInstallUnits && available.map((u) => (
        <button
          key={u.id}
          onClick={() => activate.mutate(u.id)}
          disabled={activate.isPending}
          title={`Activate ${u.name} at this branch`}
          className="flex items-center gap-1 px-2 py-0.5 text-[11px] border border-hairline text-subtle hover:border-primary hover:text-foreground"
        >
          <Sparkles className="h-3 w-3" /> {u.name}
        </button>
      ))}
      {locked.map((u) => (
        <span
          key={u.id}
          title="Not included in your current plan"
          className="flex items-center gap-1 px-2 py-0.5 text-[11px] bg-subtle/10 text-subtle"
        >
          <Lock className="h-3 w-3" /> {u.name}
        </span>
      ))}
    </div>
  );
}

function PropertyCard({
  property,
  catalog,
  entitledIds,
  onDeleted,
}: {
  property: Property;
  catalog: BusinessUnitSummary[];
  entitledIds: Set<string> | null;
  onDeleted: () => void;
}) {
  const propertyId = property.id;
  const propertyName = property.name;
  const queryClient = useQueryClient();
  const { setSelectedPropertyId, selectedPropertyId } = usePropertyContext();
  const navigate = useNavigate();
  // WP-8A2 — branch deletion is requireRole("OWNER") server-side.
  const canAdministerBranches = useHasDerived("platform.ownerAdministration");
  // Only a user with cross-branch scope (Owner) can switch into another
  // branch; everyone else is confined to their own by the server.
  const canEnterBranch = useHasDerived("platform.portfolio") && selectedPropertyId !== propertyId;
  const enterBranch = async () => {
    setSelectedPropertyId(propertyId);
    navigate({ to: await landingForBranch(propertyId) });
  };

  // This branch's OWN installs — replaces the old tenant-wide
  // accommodationActive that was (incorrectly) shared across every card;
  // shares its cache entry with BranchBusinessUnits below (identical
  // query key), so this isn't a second network request.
  const activeUnits = useQuery({ queryKey: ["my-business-units", propertyId], queryFn: () => getMyBusinessUnits(propertyId) });
  const accommodationActive = (activeUnits.data ?? []).some((u) => u.id === "accommodation");

  const toggleStatus = useMutation({
    mutationFn: () => updateProperty(propertyId, { status: property.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" }),
    onSuccess: () => {
      toast.success(property.status === "ACTIVE" ? "Branch marked inactive" : "Branch reactivated");
      queryClient.invalidateQueries({ queryKey: ["properties"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not update the branch's status."),
  });

  return (
    <Panel
      title={propertyName}
      action={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canEnterBranch && (
            <button type="button" onClick={() => void enterBranch()} className="btn-primary px-2.5 py-1 text-[11px]" aria-label={`Enter ${propertyName} operations`}>
              <DoorOpen className="h-3.5 w-3.5" aria-hidden="true" /> Enter branch
            </button>
          )}
          <button
            onClick={() => toggleStatus.mutate()}
            disabled={toggleStatus.isPending}
            className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
              property.status === "ACTIVE" ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
            }`}
          >
            {property.status === "ACTIVE" ? "Active" : "Inactive"}
          </button>
          <EditPropertyButton property={property} />
          {canAdministerBranches && <DeletePropertyButton propertyId={propertyId} propertyName={propertyName} onDeleted={onDeleted} />}
        </div>
      }
    >
      {(property.address || property.phone || property.email) && (
        <div className="px-6 pt-4 text-xs text-subtle">
          {[property.address, property.phone, property.email].filter(Boolean).join(" · ")}
        </div>
      )}
      <BranchBusinessUnits propertyId={propertyId} catalog={catalog} entitledIds={entitledIds} />
      {!accommodationActive ? (
        <p className="p-6 text-sm text-subtle">Enable Accommodation to manage room types and rooms for this branch.</p>
      ) : (
        <div className="px-6 pb-6">
          <Link
            to="/dashboard/rooms"
            onClick={() => setSelectedPropertyId(propertyId)}
            className="btn-ghost text-xs"
          >
            Manage room types &amp; rooms for {propertyName} →
          </Link>
        </div>
      )}
    </Panel>
  );
}

function PropertiesPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  // WP-8A2 — creating a branch is requireRole("OWNER") server-side
  // (portfolio/subscription decision); a GM with `properties` manages
  // existing branches only.
  const canAdministerBranches = useHasDerived("platform.ownerAdministration");
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  // Tenant-wide catalog + entitlements — the same two facts
  // dashboard.subscription.tsx uses, computed once here and handed to
  // every branch card rather than re-fetched per card.
  const catalog = useQuery({ queryKey: ["business-unit-catalog"], queryFn: getBusinessUnitCatalog, enabled: isReady });
  const subscription = useQuery({ queryKey: ["my-subscription"], queryFn: getMySubscription, enabled: isReady });
  const entitledIds = subscription.data ? new Set(subscription.data.entitlements.map((e) => e.businessUnitId)) : null;
  const queryClient = useQueryClient();

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Branch Admin · ${user!.email}`} items={navItems} propertySwitcher>
      <PageHeader title="Branches" subtitle="Manage your branches, their facilities, and which Business Units are active at each one." />

      {canAdministerBranches && (
        <div className="mt-8">
          <Panel title="Add a branch">
            <div className="p-6">
              {subscription.data?.plan.maxProperties != null && (
                <p className="mb-4 text-xs text-subtle">
                  {(properties.data ?? []).length} of {subscription.data.plan.maxProperties} branch
                  {subscription.data.plan.maxProperties === 1 ? "" : "es"} used on the “{subscription.data.plan.name}” plan. The server refuses a branch beyond the limit.
                </p>
              )}
              <NewPropertyForm onCreated={() => queryClient.invalidateQueries({ queryKey: ["properties"] })} />
            </div>
          </Panel>
        </div>
      )}

      {properties.isLoading ? (
        <div className="mt-8 grid h-40 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 space-y-8">
          {(properties.data ?? []).map((p) => (
            <PropertyCard
              key={p.id}
              property={p}
              catalog={catalog.data ?? []}
              entitledIds={entitledIds}
              onDeleted={() => queryClient.invalidateQueries({ queryKey: ["properties"] })}
            />
          ))}
        </div>
      )}
    </OpsShell>
  );
}
