import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getFooter, updateFooter } from "@/lib/api/cms";
import { NotConnectedNotice } from "./NotConnectedNotice";

// Tagline/email/phone are real, reusing the same /cms/footer endpoint as
// dashboard.content.tsx's Footer panel — this is that same data, not a
// second copy of it. Address/map/hours are new fields with nothing in the
// backend to hold them yet.
export function ContactModule() {
  const queryClient = useQueryClient();
  const footer = useQuery({ queryKey: ["cms", "footer"], queryFn: getFooter });
  const [tagline, setTagline] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");

  useEffect(() => {
    if (footer.data) {
      setTagline(footer.data.tagline ?? "");
      setContactEmail(footer.data.contactEmail ?? "");
      setContactPhone(footer.data.contactPhone ?? "");
    }
  }, [footer.data]);

  const save = useMutation({
    mutationFn: () => updateFooter({ tagline, contactEmail, contactPhone }),
    onSuccess: () => {
      toast.success("Contact details updated");
      queryClient.invalidateQueries({ queryKey: ["cms", "footer"] });
    },
    onError: () => toast.error("Could not save. Check the email is valid, if provided."),
  });

  const [address, setAddress] = useState("");
  const [mapUrl, setMapUrl] = useState("");
  const [hours, setHours] = useState("");

  return (
    <div className="grid gap-8">
      {footer.isLoading ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-5 w-5 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="grid gap-4 max-w-xl">
          <p className="text-xs text-subtle -mt-2">Shown in your site's footer. Leave blank to use the built-in default copy.</p>
          <div>
            <Label>Tagline</Label>
            <Textarea className="mt-1.5" rows={2} value={tagline} onChange={(e) => setTagline(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Contact email</Label>
              <Input type="email" className="mt-1.5" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
            </div>
            <div>
              <Label>Contact phone</Label>
              <Input className="mt-1.5" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
            </div>
          </div>
          <button onClick={() => save.mutate()} disabled={save.isPending} className="btn-primary mt-2 w-fit">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
          </button>
        </div>
      )}

      <div className="border-t border-hairline pt-8">
        <div className="text-[11px] uppercase tracking-widest text-subtle">Address &amp; hours</div>
        <div className="mt-4 max-w-xl">
          <NotConnectedNotice />
        </div>
        <div className="mt-6 grid gap-4 max-w-xl">
          <div>
            <Label>Physical address</Label>
            <Textarea className="mt-1.5" rows={2} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Diani Beach Road, Kwale County" />
          </div>
          <div>
            <Label>Map embed URL</Label>
            <Input className="mt-1.5" value={mapUrl} onChange={(e) => setMapUrl(e.target.value)} placeholder="https://maps.google.com/..." />
          </div>
          <div>
            <Label>Front desk hours</Label>
            <Input className="mt-1.5" value={hours} onChange={(e) => setHours(e.target.value)} placeholder="24 hours" />
          </div>
        </div>
      </div>
    </div>
  );
}
