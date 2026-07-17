import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { StatusPill } from "@/components/hospitality/status-pill";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createStaff, listStaff } from "@/lib/api/tenants";
import { ApiError } from "@/lib/api/client";
import { formatDate, roleLabel } from "@/lib/format";
import { RestrictedNotice } from "@/components/hospitality/restricted-notice";
import { useAuth } from "@/hooks/use-auth";

const schema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(8, "At least 8 characters"),
  role: z.enum(["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"]),
});
type FormValues = z.infer<typeof schema>;

function NewStaffDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { role: "FRONT_DESK" } });

  const create = useMutation({
    mutationFn: createStaff,
    onSuccess: () => {
      toast.success("Staff account created");
      queryClient.invalidateQueries({ queryKey: ["staff"] });
      reset({ role: "FRONT_DESK" });
      setOpen(false);
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError && error.status === 409
          ? "A user with this email already exists"
          : "Could not create the staff account.",
      );
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> New staff account
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New staff account</DialogTitle>
          <DialogDescription>
            They'll sign in with this email and password at the same login page you use.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="staff-email">Email</Label>
            <Input id="staff-email" type="email" {...register("email")} />
            {errors.email && <p className="text-xs text-danger">{errors.email.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="staff-password">Temporary password</Label>
            <Input id="staff-password" type="password" {...register("password")} />
            {errors.password && <p className="text-xs text-danger">{errors.password.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label>Role</Label>
            <Controller
              control={control}
              name="role"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="GM">General Manager</SelectItem>
                    <SelectItem value="FRONT_DESK">Front Desk</SelectItem>
                    <SelectItem value="HOUSEKEEPING">Housekeeping</SelectItem>
                    <SelectItem value="KITCHEN">Kitchen</SelectItem>
                    <SelectItem value="LAUNDRY">Laundry</SelectItem>
                    <SelectItem value="SECURITY">Security</SelectItem>
                    <SelectItem value="ACCOUNTING">Accounting</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Create account
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StaffManagement({ eyebrow = "Setup" }: { eyebrow?: string }) {
  const { data: auth } = useAuth();
  const allowed = auth?.user.role === "OWNER" || auth?.user.role === "GM";

  const staff = useQuery({ queryKey: ["staff"], queryFn: listStaff, enabled: allowed });

  if (!allowed) {
    return <RestrictedNotice />;
  }

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow={eyebrow}
        title="Staff"
        description="Staff accounts and access across your properties."
        actions={<NewStaffDialog />}
      />

      <GlassPanel className="overflow-hidden">
        {staff.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Added</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {(staff.data ?? []).map((s) => (
                  <tr key={s.id} className="transition-colors hover:bg-white/5">
                    <td className="px-4 py-3 font-medium">{s.email}</td>
                    <td className="px-4 py-3">
                      <StatusPill tone={s.role === "OWNER" ? "gold" : "muted"}>{roleLabel(s.role)}</StatusPill>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{formatDate(s.createdAt)}</td>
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
