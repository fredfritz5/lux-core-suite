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
import { createTrainer, deleteTrainer, listTrainers, updateTrainer, linkTrainerToStaff } from "@/lib/api/gymTrainers";
import { listStaff } from "@/lib/api/staff";
import { ApiError } from "@/lib/api/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export const Route = createFileRoute("/dashboard/gym/trainers")({
  head: () => ({ meta: [{ title: "Trainers — Gym" }, { name: "robots", content: "noindex" }] }),
  component: TrainersPage,
});

function TrainersPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const trainers = useQuery({ queryKey: ["gym", "trainers", filterPropertyId], queryFn: listTrainers, enabled: isReady });
  const staff = useQuery({ queryKey: ["staff", filterPropertyId], queryFn: () => listStaff(filterPropertyId), enabled: isReady });
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [specialties, setSpecialties] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["gym", "trainers"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const create = useMutation({
    mutationFn: () =>
      createTrainer({
        name,
        bio: bio || undefined,
        specialties: specialties
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      toast.success("Trainer added");
      setName("");
      setBio("");
      setSpecialties("");
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updateTrainer(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteTrainer(id),
    onSuccess: () => {
      toast.success("Trainer removed");
      invalidate();
    },
    onError,
  });
  const linkStaff = useMutation({
    mutationFn: ({ id, staffId }: { id: string; staffId: string | null }) => linkTrainerToStaff(id, staffId),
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

  const rows = trainers.data ?? [];
  const staffRows = staff.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Users className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Trainers</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Profiles and specialties for your training staff.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New trainer">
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
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="John Otieno" className="border border-hairline bg-background px-3 py-2" />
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
                placeholder="Strength Training, HIIT"
                className="border border-hairline bg-background px-3 py-2"
              />
            </label>
            <button type="submit" disabled={create.isPending || !name.trim()} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add trainer
            </button>
          </form>
        </Panel>

        <Panel title="Trainers">
          {trainers.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No trainers yet — add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((trainer) => (
                <div key={trainer.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{trainer.name}</div>
                    {trainer.specialties.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {trainer.specialties.map((s) => (
                          <span key={s} className="px-1.5 py-0.5 text-[10px] bg-stone text-subtle">
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                    <label className="mt-2 flex items-center gap-2 text-[11px] text-subtle">
                      <span>Staff record:</span>
                      <select
                        value={trainer.staffId ?? ""}
                        onChange={(e) => linkStaff.mutate({ id: trainer.id, staffId: e.target.value || null })}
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
                          <DialogTitle className="font-sans">Photo — {trainer.name}</DialogTitle>
                        </DialogHeader>
                        <MediaUploader category="GYM_TRAINER" linkedToId={trainer.id} label="Photo" />
                      </DialogContent>
                    </Dialog>
                    <button
                      onClick={() => toggleActive.mutate({ id: trainer.id, isActive: !trainer.isActive })}
                      className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                        trainer.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
                      }`}
                    >
                      {trainer.isActive ? "Active" : "Inactive"}
                    </button>
                    <button onClick={() => remove.mutate(trainer.id)} className="text-subtle hover:text-destructive">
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
