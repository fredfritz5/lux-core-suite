import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createGuest, listGuests } from "@/lib/api/guests";
import { formatDate } from "@/lib/format";

export const Route = createFileRoute("/admin/guests")({
  component: Guests,
});

const schema = z.object({
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional(),
  email: z.union([z.literal(""), z.string().email()]).optional(),
});
type FormValues = z.infer<typeof schema>;

function NewGuestDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const create = useMutation({
    mutationFn: (values: FormValues) =>
      createGuest({ name: values.name, phone: values.phone || undefined, email: values.email || undefined }),
    onSuccess: () => {
      toast.success("Guest added");
      queryClient.invalidateQueries({ queryKey: ["guests"] });
      reset();
      setOpen(false);
    },
    onError: () => toast.error("Could not add the guest. Please try again."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> New guest
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New guest</DialogTitle>
          <DialogDescription>
            Add a guest profile ahead of their stay, or for a corporate account you book on behalf of.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">Name</Label>
            <Input id="name" {...register("name")} />
            {errors.name && <p className="text-xs text-danger">{errors.name.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="phone">Phone</Label>
            <Input id="phone" placeholder="2547XXXXXXXX" {...register("phone")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">Email (optional)</Label>
            <Input id="email" type="email" {...register("email")} />
            {errors.email && <p className="text-xs text-danger">{errors.email.message}</p>}
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Add guest
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Guests() {
  const guests = useQuery({ queryKey: ["guests"], queryFn: listGuests });

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Front office"
        title="Guests"
        description="Every guest who has stayed or is booked to stay, deduplicated by phone number."
        actions={<NewGuestDialog />}
      />

      <GlassPanel className="overflow-hidden">
        {guests.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (guests.data ?? []).length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">No guests yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Guest since</th>
                  <th className="px-4 py-3">Most recent stay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {(guests.data ?? []).map((g) => (
                  <tr key={g.id} className="transition-colors hover:bg-white/5">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-2 text-[10px] font-medium ring-1 ring-white/10">
                          {g.name
                            .split(" ")
                            .map((s) => s[0])
                            .slice(0, 2)
                            .join("")}
                        </div>
                        <span className="font-medium">{g.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{g.phone ?? "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground">{g.email ?? "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground">{formatDate(g.createdAt)}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {g.reservations && g.reservations.length > 0
                        ? formatDate(g.reservations[0].checkIn)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
