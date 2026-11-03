import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { ApiError } from "@/lib/api/client";
import { updateStaffStatus } from "@/lib/api/staff";
import type { Staff } from "@/lib/api/types";

// Removing someone who no longer works here. It does NOT erase the person: payments they took, orders they rang and the
// audit trail all point at their record, so erasing it would break that history. "Remove" ends their employment
// (the server blocks their sign-in and signs them out) and "Reactivate" undoes it. The server also refuses the removals
// that would lock the organization out (yourself, the last Owner) or leave a till open; its sentence is shown here.
export type RemoveStaffMode = "remove" | "reactivate";

export function RemoveStaffDialog({
  staff,
  mode,
  onClose,
  onDone,
}: {
  staff: Staff;
  mode: RemoveStaffMode;
  onClose: () => void;
  onDone: () => void;
}) {
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const removing = mode === "remove";
  const hasLogin = Boolean(staff.user);

  const change = useMutation({
    mutationFn: () => updateStaffStatus(staff.id, removing ? "TERMINATED" : "ACTIVE"),
    onSuccess: () => {
      toast.success(removing ? `${staff.fullName} was removed from staff.` : `${staff.fullName} is active again.`);
      onDone();
      onClose();
    },
    onError: (error: unknown) => setProblem(error instanceof ApiError ? error.message : "Something went wrong. Nothing was changed."),
  });

  return (
    <AlertDialog open onOpenChange={(open) => !open && !change.isPending && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{removing ? `Remove ${staff.fullName} from staff?` : `Bring ${staff.fullName} back?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {removing ? "Use this when the person has left and should no longer work here." : "They will show as active staff again."}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <ul className="grid gap-2 text-sm leading-6">
          {removing ? (
            <>
              <li>• {hasLogin ? `${staff.user!.email} is signed out straight away and can't sign in again.` : "They have no login, so nothing changes about system access."}</li>
              <li>• They disappear from active staff lists and rosters.</li>
              <li>• Their history stays: payments they took, orders and audit entries still show their name.</li>
              <li>• You can bring them back later by reactivating them.</li>
            </>
          ) : (
            <>
              <li>• They appear in active staff lists again.</li>
              <li>• {hasLogin ? `${staff.user!.email} can sign in again with the same password. Give them a new one if you are unsure who knows it.` : "They have no login, so nothing changes about system access."}</li>
            </>
          )}
        </ul>

        {removing && (
          <label htmlFor="remove-staff-sure" className="mt-1 flex items-start gap-3 rounded-md border border-hairline p-3 text-sm">
            <Checkbox id="remove-staff-sure" checked={sure} onCheckedChange={(v) => setSure(v === true)} className="mt-0.5" />
            <span>{hasLogin ? `I understand ${staff.fullName} will lose access right away.` : `I confirm ${staff.fullName} no longer works here.`}</span>
          </label>
        )}

        {problem && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {problem}
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={change.isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={change.isPending || (removing && !sure)}
            // Stay open on a refusal so the reason can be read; the mutation closes the dialog itself on success.
            onClick={(event) => {
              event.preventDefault();
              setProblem(null);
              change.mutate();
            }}
            className={removing ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : undefined}
          >
            {change.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : removing ? "Remove from staff" : "Reactivate"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
