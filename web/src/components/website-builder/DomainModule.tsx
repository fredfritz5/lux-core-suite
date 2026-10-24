import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api/client";
import { updateTenantDomain } from "@/lib/api/tenants";
import type { TenantSettings } from "@/lib/api/types";

// Every tenant gets a working, shareable guest-site link the instant they
// sign up — no DNS, no waiting: /{slug}/guest, resolved by the $tenantSlug
// route param (see $tenantSlug.guest.tsx's beforeLoad and
// shared/http/publicTenant.ts's x-tenant-slug handling). It's the exact same
// guest booking site (Rooms/Facilities/Book/etc.) a real connected domain
// would show — a real domain is the eventual upgrade once the owner actually
// owns and points one, optional, not required to have a working link today.
//
// Shared between /dashboard/settings and the Website Builder's Domain
// module — same real backend endpoint, one implementation.
export function DomainModule({ tenant, canEditDomain }: { tenant: TenantSettings; canEditDomain: boolean }) {
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [domainInput, setDomainInput] = useState(tenant.domain ?? "");

  const previewLink =
    typeof window !== "undefined" ? `${window.location.origin}/${tenant.slug}/guest` : "";
  const liveLink = tenant.domain ? `https://${tenant.domain}` : null;

  const copyLink = async () => {
    await navigator.clipboard.writeText(previewLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const saveDomain = useMutation({
    mutationFn: () => updateTenantDomain(domainInput.trim()),
    onSuccess: () => {
      toast.success("Domain connected");
      queryClient.invalidateQueries({ queryKey: ["tenants", "me"] });
    },
    onError: (error: unknown) =>
      toast.error(
        error instanceof ApiError ? error.message : "Could not connect that domain. Please try again.",
      ),
  });

  // minmax(0,1fr): a grid item otherwise refuses to shrink below its content, so the long
  // guest-site URL pushed this whole block past its card on phones and the card clipped it.
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div>
        <div className="text-[11px] uppercase tracking-widest text-subtle">
          {liveLink ? "Live guest site" : "Preview link"}
        </div>
        <p className="mt-1 text-sm text-subtle">
          {liveLink
            ? "Guests reach your site at your connected domain. The preview link below still works too."
            : "Works right now, with no setup. Share it with guests until you connect your own domain."}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 basis-full break-all border border-hairline bg-stone/40 px-3 py-2 text-sm sm:basis-0" title={liveLink ?? previewLink}>
            {liveLink ?? previewLink}
          </code>
          <button onClick={copyLink} className="btn-ghost text-xs" type="button">
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <a href={liveLink ?? previewLink} target="_blank" rel="noreferrer" className="btn-ghost text-xs">
            <ExternalLink className="h-3.5 w-3.5" /> Open
          </a>
        </div>
      </div>

      <div className="border-t border-hairline pt-6">
        <Label>Your own domain (optional)</Label>
        <p className="mt-1 text-sm text-subtle">
          Point your domain's DNS at this platform, then enter it here to serve your guest site there instead
          of the preview link.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Input
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
            placeholder="yourhotel.co.ke"
            disabled={!canEditDomain}
            className="w-full max-w-xs"
          />
          {canEditDomain && (
            <button
              onClick={() => saveDomain.mutate()}
              disabled={saveDomain.isPending || !domainInput.trim()}
              className="btn-primary text-sm"
              type="button"
            >
              {saveDomain.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
            </button>
          )}
        </div>
        {!canEditDomain && <p className="mt-2 text-xs text-subtle">Only an Owner can change the connected domain.</p>}
      </div>
    </div>
  );
}
