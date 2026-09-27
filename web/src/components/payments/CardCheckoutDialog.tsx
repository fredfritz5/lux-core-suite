import { useEffect } from "react";
import { toast } from "sonner";
import { CheckCircle2, Copy, ExternalLink, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Shared by every Business Unit's "Pay card" flow and the guest portal's
// own bill payment — a CARD payment through Razzo Pay never settles
// synchronously like Cash/legacy M-Pesa did (it hands back a Pesapal
// checkoutUrl the payer has to actually complete), so every caller of
// initiateGatewayPayment/initiateMpesaPayment(method: "CARD") needs
// somewhere to show that link and wait, instead of the checkoutUrl
// being silently discarded (the exact bug this closes — the "Pay card"
// button used to just show a generic toast and go nowhere).
//
// This component polls but never fetches on its own: `settled` is
// computed by the caller from whatever query already represents the
// order/appointment/reservation (e.g. `order.status === "PAID"`), and
// `onPoll` is that same query's own refetch/invalidate — reusing each
// page's existing data flow rather than adding a parallel payment-status
// endpoint.
interface CardCheckoutDialogProps {
  checkoutUrl: string;
  settled: boolean;
  onPoll: () => void;
  onClose: () => void;
}

export function CardCheckoutDialog({ checkoutUrl, settled, onPoll, onClose }: CardCheckoutDialogProps) {
  useEffect(() => {
    if (settled) return;
    const interval = setInterval(onPoll, 4000);
    return () => clearInterval(interval);
  }, [settled, onPoll]);

  useEffect(() => {
    if (!settled) return;
    toast.success("Payment confirmed");
    const timeout = setTimeout(onClose, 1500);
    return () => clearTimeout(timeout);
  }, [settled, onClose]);

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="font-sans">Card / mobile money checkout</DialogTitle>
        </DialogHeader>
        {settled ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <CheckCircle2 className="h-10 w-10 text-green-600" />
            <p className="text-sm font-medium">Payment confirmed</p>
          </div>
        ) : (
          <div className="flex flex-col gap-4 py-2">
            <p className="text-sm text-subtle">
              Open this link on the payer's phone (or hand them this device) to complete payment by card or mobile
              money. This closes on its own once the payment is confirmed.
            </p>
            <div className="rounded-md border border-input bg-muted/30 px-3 py-2 text-xs break-all">{checkoutUrl}</div>
            <div className="flex gap-2">
              <a
                href={checkoutUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-primary flex-1 inline-flex items-center justify-center gap-2 text-xs"
              >
                <ExternalLink className="h-4 w-4" /> Open checkout
              </a>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(checkoutUrl);
                  toast.success("Link copied");
                }}
                className="btn-ghost inline-flex items-center justify-center gap-2 px-3 text-xs"
              >
                <Copy className="h-4 w-4" /> Copy
              </button>
            </div>
            <div className="flex items-center gap-2 text-xs text-subtle">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Waiting for payment confirmation…
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
