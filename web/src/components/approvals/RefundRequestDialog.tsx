import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { requestRefund, refundProgress, type Approval } from "@/lib/api/approvals";
import { ApiError } from "@/lib/api/client";

// Asks for a refund of ONE completed payment. This only creates a request: nothing is refunded until a manager approves it AND
// the refund is carried out (and confirmed). The dialog says so, and afterwards shows the honest status.
export function RefundRequestDialog({ payment, onClose }: { payment: { id: string; amount: string; method: string } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [created, setCreated] = useState<Approval | null>(null);

  const submit = useMutation({
    mutationFn: () => requestRefund(payment!.id, reason.trim()),
    onSuccess: (a) => {
      setCreated(a);
      qc.invalidateQueries({ queryKey: ["approvals-mine"] });
      toast.success("Refund request sent to a manager");
    },
    onError: (e: unknown) => {
      if (e instanceof ApiError && e.status === 409) toast.error("A refund request for this payment is already open.");
      else toast.error(e instanceof Error ? e.message : "Could not send the request.");
    },
  });

  const close = () => {
    setReason("");
    setCreated(null);
    onClose();
  };

  return (
    <Dialog open={!!payment} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Request a refund</DialogTitle>
        </DialogHeader>
        {payment && !created && (
          <form
            className="grid gap-3 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim().length >= 3) submit.mutate();
            }}
          >
            <p>
              Payment of <b>{Number(payment.amount).toLocaleString("en-KE", { minimumFractionDigits: 2 })}</b> by {payment.method.toLowerCase()}.
            </p>
            <p className="rounded-md bg-primary-wash p-2 text-xs">This only asks a manager. Nothing is refunded until it is approved and the refund has been carried out.</p>
            <label className="grid gap-1">
              <span>Why is this being refunded?</span>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500} className="rounded-md border border-hairline bg-background p-2" data-testid="refund-reason" required />
            </label>
            <button type="submit" disabled={submit.isPending || reason.trim().length < 3} className="btn-primary px-4 py-2" data-testid="refund-submit">
              Send request
            </button>
          </form>
        )}
        {created && (
          <div className="grid gap-2 text-sm" data-testid="refund-created">
            <p>
              <b>Request sent.</b> {refundProgress(created).label}.
            </p>
            <p className="text-xs text-subtle">You can follow it under Approvals, My requests.</p>
            <button type="button" onClick={close} className="btn-ghost px-4 py-2">
              Done
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
