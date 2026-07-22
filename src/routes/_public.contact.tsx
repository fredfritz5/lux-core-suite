import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Loader2 } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePropertyName } from "@/hooks/use-property-name";
import { sendContactMessage } from "@/lib/api/public";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/_public/contact")({
  head: () => ({ meta: [{ title: "Contact" }] }),
  component: Contact,
});

// A real enquiry, not a form that goes nowhere — this posts straight into
// the property's own staff notification feed (see publicRoutes.ts's
// /public/contact), the same real channel every other guest-facing event
// already uses.
function Contact() {
  const propertyName = usePropertyName();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  const send = useMutation({
    mutationFn: () => sendContactMessage({ name, email: email || undefined, phone: phone || undefined, message }),
    onError: (err) => setError(err instanceof ApiError ? err.message : "Could not send your message."),
  });

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} />
      <section className="container-luxe pt-40 pb-32">
        <div className="mx-auto max-w-xl">
          <div className="eyebrow text-center">Get in Touch</div>
          <h1 className="display-2 mt-4 text-center">Message {propertyName}</h1>
          <p className="mt-6 text-center text-muted-foreground">
            A real message straight to the front desk — not a form that disappears into nowhere.
          </p>

          {send.isSuccess ? (
            <div className="mt-12 flex flex-col items-center gap-3 bg-card border border-border p-10 text-center">
              <CheckCircle2 className="h-8 w-8 text-primary" />
              <p className="font-display text-xl">Message sent.</p>
              <p className="text-sm text-muted-foreground">The team will get back to you shortly.</p>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setError(null);
                send.mutate();
              }}
              className="mt-12 space-y-5 bg-card border border-border p-8"
            >
              <div className="space-y-1.5">
                <Label htmlFor="c-name">Name</Label>
                <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="c-email">Email</Label>
                  <Input id="c-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="c-phone">Phone</Label>
                  <Input id="c-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="c-message">Message</Label>
                <textarea
                  id="c-message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  required
                  rows={5}
                  className="w-full rounded-sm border border-border bg-background p-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              {error && <p className="text-xs text-destructive">{error}</p>}
              <button type="submit" className="btn-luxe w-full" disabled={send.isPending || !name || !message}>
                {send.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Send Message
              </button>
            </form>
          )}
        </div>
      </section>
      <SiteFooter propertyName={propertyName} />
    </div>
  );
}
