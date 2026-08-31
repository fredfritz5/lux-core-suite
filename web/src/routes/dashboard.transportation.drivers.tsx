import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Users } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { MediaUploader } from "@/components/ops/MediaUploader";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { createDriver, deleteDriver, listDrivers, updateDriver, linkDriverToStaff } from "@/lib/api/transportationDrivers";
import { listStaff } from "@/lib/api/staff";
import { ApiError } from "@/lib/api/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard/transportation/drivers")({
  head: () => ({ meta: [{ title: "Drivers — Transportation" }, { name: "robots", content: "noindex" }] }),
  component: DriversPage,
});

function DriversPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const drivers = useQuery({
    queryKey: ["transportation", "drivers", filterPropertyId],
    queryFn: listDrivers,
    enabled: isReady,
  });
  const staff = useQuery({ queryKey: ["staff", filterPropertyId], queryFn: () => listStaff(filterPropertyId), enabled: isReady });
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [licenseNumber, setLicenseNumber] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["transportation", "drivers"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () =>
      createDriver({
        name,
        phone: phone || undefined,
        licenseNumber: licenseNumber || undefined,
      }),
    onSuccess: () => {
      toast.success("Driver added");
      setName("");
      setPhone("");
      setLicenseNumber("");
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateDriver(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteDriver(id),
    onSuccess: () => {
      toast.success("Driver removed");
      invalidate();
    },
    onError,
  });
  const linkStaff = useMutation({
    mutationFn: ({ id, staffId }: { id: string; staffId: string | null }) => linkDriverToStaff(id, staffId),
    onSuccess: () => {
      toast.success("Staff link updated");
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

  const rows = drivers.data ?? [];
  const staffRows = staff.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Transportation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Users className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Drivers</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Profiles and license details for your driving staff.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New driver">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Peter Mwangi" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Phone (optional)</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">License number (optional)</span>
              <input value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add driver
            </button>
          </form>
        </Panel>

        <Panel title="Drivers">
          {drivers.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No drivers yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((driver) => (
                <div key={driver.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{driver.name}</div>
                    <div className="text-[11px] text-subtle">
                      {driver.phone ?? "No phone"}
                      {driver.licenseNumber ? ` · License ${driver.licenseNumber}` : ""}
                    </div>
                    <label className="mt-2 flex items-center gap-2 text-[11px] text-subtle">
                      <span>Staff record:</span>
                      <select
                        value={driver.staffId ?? ""}
                        onChange={(e) => linkStaff.mutate({ id: driver.id, staffId: e.target.value || null })}
                        className="border border-hairline bg-background px-1.5 py-0.5"
                      >
                        <option value="">Not linked (no login/workforce tracking)</option>
                        {staffRows.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.fullName}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Dialog>
                      <DialogTrigger className="btn-ghost text-xs">Photo</DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle className="font-sans">Photo — {driver.name}</DialogTitle>
                        </DialogHeader>
                        <MediaUploader category="DRIVER" linkedToId={driver.id} label="Photo" />
                      </DialogContent>
                    </Dialog>
                    <button
                      onClick={() => toggleActive.mutate({ id: driver.id, isActive: !driver.isActive })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        driver.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {driver.isActive ? "Active" : "Inactive"}
                    </button>
                    <button onClick={() => remove.mutate(driver.id)} className="text-subtle hover:text-destructive">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
