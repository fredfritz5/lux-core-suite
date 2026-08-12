import { toast } from "sonner";
import { Copy } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ActivateGuestPortalResult } from "@/lib/api/reservations";

// Shown right after activating (or reactivating) a guest's portal access,
// on both the Reservations and Front Desk pages. Email delivery is
// genuinely unreliable right now, so this is the real fallback: front
// desk reads the password off the screen and hands it to the guest
// directly (in person, WhatsApp, a note) regardless of whether the email
// actually lands — the credentials are never shown again after this
// dialog closes, only the bcrypt hash persists server-side.
export function GuestCredentialsDialog({
  result,
  onClose,
}: {
  result: ActivateGuestPortalResult;
  onClose: () => void;
}) {
  const copyBoth = () => {
    navigator.clipboard.writeText(
      `Username: ${result.username}\nTemporary password: ${result.temporaryPassword}`,
    );
    toast.success("Copied");
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Guest portal credentials</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          {result.emailSent
            ? "An email with these details was also sent to the guest."
            : "The email could not be sent — read these to the guest directly, or share them another way."}
        </p>
        <div className="border border-hairline p-4 space-y-4">
          <div>
            <div className="text-[10px] uppercase tracking-widest text-subtle">
              Username (email)
            </div>
            <div className="mt-1 font-mono text-sm">{result.username}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-widest text-subtle">
              Temporary password
            </div>
            <div className="mt-1 font-mono text-xl font-semibold tracking-wide">
              {result.temporaryPassword}
            </div>
          </div>
        </div>
        {!result.emailSent && result.emailError && (
          <p className="text-xs text-destructive">{result.emailError}</p>
        )}
        <div className="flex gap-2">
          <button onClick={copyBoth} className="btn-ghost text-xs">
            <Copy className="h-3.5 w-3.5" /> Copy both
          </button>
          <button onClick={onClose} className="btn-primary text-xs ml-auto">
            Done
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
