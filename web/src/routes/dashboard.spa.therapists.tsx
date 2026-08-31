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
import {
  createTherapist,
  deleteTherapist,
  listTherapists,
  updateTherapist,
  setTherapistAvailability,
  linkTherapistToStaff,
  type SpaTherapist,
} from "@/lib/api/spaTherapists";
import { listStaff } from "@/lib/api/staff";
import { ApiError } from "@/lib/api/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard/spa/therapists")({
  head: () => ({ meta: [{ title: "Therapists — Spa" }, { name: "robots", content: "noindex" }] }),
  component: TherapistsPage,
});

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function TherapistsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const therapists = useQuery({
    queryKey: ["spa", "therapists", filterPropertyId],
    queryFn: listTherapists,
    enabled: isReady,
  });
  const staff = useQuery({
    queryKey: ["staff", filterPropertyId],
    queryFn: () => listStaff(filterPropertyId),
    enabled: isReady,
  });
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [specialties, setSpecialties] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["spa", "therapists"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () =>
      createTherapist({
        name,
        bio: bio || undefined,
        specialties: specialties
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      toast.success("Therapist added");
      setName("");
      setBio("");
      setSpecialties("");
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateTherapist(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteTherapist(id),
    onSuccess: () => {
      toast.success("Therapist removed");
      invalidate();
    },
    onError,
  });
  const linkStaff = useMutation({
    mutationFn: ({ id, staffId }: { id: string; staffId: string | null }) => linkTherapistToStaff(id, staffId),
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

  const rows = therapists.data ?? [];
  const staffRows = staff.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Spa · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Users className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Therapists</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Profiles, specialties, and each therapist's usual weekly working hours.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New therapist">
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
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Amina Hassan" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Bio (optional)</span>
              <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Specialties (comma-separated)</span>
              <input
                value={specialties}
                onChange={(e) => setSpecialties(e.target.value)}
                placeholder="Deep Tissue, Hot Stone"
                className="border border-hairline bg-background px-3 py-2"
              />
            </label>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add therapist
            </button>
          </form>
        </Panel>

        <Panel title="Therapists">
          {therapists.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No therapists yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((therapist) => (
                <div key={therapist.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{therapist.name}</div>
                    {therapist.specialties.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {therapist.specialties.map((s) => (
                          <span key={s} className="px-1.5 py-0.5 text-[10px] bg-stone text-subtle">
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                    <label className="mt-2 flex items-center gap-2 text-[11px] text-subtle">
                      <span>Staff record:</span>
                      <select
                        value={therapist.staffId ?? ""}
                        onChange={(e) => linkStaff.mutate({ id: therapist.id, staffId: e.target.value || null })}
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
                          <DialogTitle className="font-sans">Photo — {therapist.name}</DialogTitle>
                        </DialogHeader>
                        <MediaUploader category="SPA_THERAPIST" linkedToId={therapist.id} label="Photo" />
                      </DialogContent>
                    </Dialog>
                    <ScheduleDialog therapist={therapist} onSaved={invalidate} />
                    <button
                      onClick={() => toggleActive.mutate({ id: therapist.id, isActive: !therapist.isActive })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        therapist.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {therapist.isActive ? "Active" : "Inactive"}
                    </button>
                    <button onClick={() => remove.mutate(therapist.id)} className="text-subtle hover:text-destructive">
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

// A 7-row Sun–Sat grid — each day toggled on/off, with a start/end time
// pair shown only when that day is enabled. Submits the whole week in one
// PUT (setTherapistAvailability replaces the full set), matching how the
// backend models this as a template a person edits as a whole, not one
// day at a time.
function ScheduleDialog({ therapist, onSaved }: { therapist: SpaTherapist; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState<Record<number, { enabled: boolean; startTime: string; endTime: string }>>(() => {
    const initial: Record<number, { enabled: boolean; startTime: string; endTime: string }> = {};
    for (let d = 0; d < 7; d++) {
      const existing = therapist.availability.find((a) => a.dayOfWeek === d);
      initial[d] = existing
        ? { enabled: true, startTime: existing.startTime, endTime: existing.endTime }
        : { enabled: false, startTime: "09:00", endTime: "17:00" };
    }
    return initial;
  });

  const save = useMutation({
    mutationFn: () =>
      setTherapistAvailability(
        therapist.id,
        Object.entries(days)
          .filter(([, v]) => v.enabled)
          .map(([dayOfWeek, v]) => ({ dayOfWeek: Number(dayOfWeek), startTime: v.startTime, endTime: v.endTime })),
      ),
    onSuccess: () => {
      toast.success("Schedule saved");
      onSaved();
      setOpen(false);
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not save schedule."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-xs">Schedule</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Weekly schedule — {therapist.name}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2 py-2">
          {DAY_LABELS.map((label, d) => (
            <div key={d} className="flex items-center gap-3 text-sm">
              <label className="flex w-24 items-center gap-2">
                <input
                  type="checkbox"
                  checked={days[d].enabled}
                  onChange={(e) => setDays((prev) => ({ ...prev, [d]: { ...prev[d], enabled: e.target.checked } }))}
                />
                {label}
              </label>
              <input
                type="time"
                value={days[d].startTime}
                disabled={!days[d].enabled}
                onChange={(e) => setDays((prev) => ({ ...prev, [d]: { ...prev[d], startTime: e.target.value } }))}
                className="border border-hairline bg-background px-2 py-1 disabled:opacity-40"
              />
              <span className="text-subtle">to</span>
              <input
                type="time"
                value={days[d].endTime}
                disabled={!days[d].enabled}
                onChange={(e) => setDays((prev) => ({ ...prev, [d]: { ...prev[d], endTime: e.target.value } }))}
                className="border border-hairline bg-background px-2 py-1 disabled:opacity-40"
              />
            </div>
          ))}
        </div>
        <button onClick={() => save.mutate()} disabled={save.isPending} className="btn-primary justify-center disabled:opacity-50">
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save schedule"}
        </button>
      </DialogContent>
    </Dialog>
  );
}
