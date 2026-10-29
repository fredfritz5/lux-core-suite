import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Printer } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getReceipt, issueReceipt, previewReceipt, recordPrint } from "@/lib/api/receipts";

// Shared receipt viewer for any completed payment (Cashier, Front Desk, Restaurant... later). Opening it issues the receipt if
// there is none yet (the server is idempotent and refuses pending/failed payments) or shows the existing one. "Print" records
// the print (first = printed, later = a marked REPRINT) and opens the browser's print dialog. A refunded payment shows its
// linked refund note; the original is never changed. This is a payment receipt, not a fiscal (eTIMS) tax invoice.
export function ReceiptDialog({ paymentId, onClose }: { paymentId: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const frame = useRef<HTMLIFrameElement>(null);

  const issued = useQuery({ queryKey: ["receipt-issue", paymentId], queryFn: () => issueReceipt(paymentId!), enabled: !!paymentId, retry: false, staleTime: Infinity });
  const receiptId = issued.data?.id;
  const detail = useQuery({ queryKey: ["receipt", receiptId], queryFn: () => getReceipt(receiptId!), enabled: !!receiptId });
  const preview = useQuery({ queryKey: ["receipt-preview", receiptId], queryFn: () => previewReceipt(receiptId!), enabled: !!receiptId });
  const refundNoteId = detail.data?.refundNote?.id;
  const note = useQuery({ queryKey: ["receipt-preview", refundNoteId], queryFn: () => previewReceipt(refundNoteId!), enabled: !!refundNoteId });

  const print = useMutation({
    mutationFn: (id: string) => recordPrint(id),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["receipt", receiptId] });
      const doc = frame.current?.contentWindow;
      if (doc) {
        doc.document.open();
        doc.document.write(r.html);
        doc.document.close();
        doc.focus();
        doc.print();
      }
      toast.success(r.action === "REPRINTED" ? `Reprint recorded (copy ${r.copy})` : "Print recorded");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "Could not record the print."),
  });

  const err = issued.error instanceof Error ? issued.error.message : null;

  return (
    <Dialog open={!!paymentId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Receipt</DialogTitle>
        </DialogHeader>
        {issued.isLoading && <Loader2 className="mx-auto h-5 w-5 animate-spin text-subtle" />}
        {err && (
          <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive" data-testid="receipt-error">
            {err}
          </p>
        )}
        {detail.data && (
          <div className="grid gap-3 text-sm" data-testid="receipt-panel">
            <div className="flex items-center justify-between">
              <span className="font-semibold" data-testid="receipt-number">{detail.data.receiptNumber}</span>
              <span className="text-xs text-subtle">Payment: {detail.data.paymentStatus ?? "-"}</span>
            </div>
            {detail.data.refundNote && (
              <p className="rounded-md bg-primary-wash p-2 text-xs" data-testid="refund-note-link">
                This payment was refunded. Refund note <b>{detail.data.refundNote.receiptNumber}</b> is linked below; the original receipt is unchanged.
              </p>
            )}
            {preview.data && <iframe ref={frame} title="Receipt preview" srcDoc={preview.data.html} className="h-80 w-full rounded-md border border-hairline bg-white" />}
            {note.data && <iframe title="Refund note" srcDoc={note.data.html} className="h-64 w-full rounded-md border border-hairline bg-white" />}
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => receiptId && print.mutate(receiptId)} disabled={print.isPending || !receiptId} className="btn-primary px-4 py-2 text-sm" data-testid="receipt-print">
                <Printer className="h-4 w-4" /> Print
              </button>
              <span className="text-xs text-subtle">
                {(detail.data.history ?? []).filter((h) => h.action !== "ISSUED").length > 0 ? "Printed before: reprints are marked and recorded." : "Not printed yet."} Not a tax invoice.
              </span>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
