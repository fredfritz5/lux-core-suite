import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Loader2, MessageCircle } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { PageHero } from "@/components/site/PageHero";
import { sendContactMessage } from "@/lib/api/public";
import { ApiError } from "@/lib/api/client";
import heroLobby from "@/assets/hero-lobby.jpg";

export const Route = createFileRoute("/$tenantSlug/guest/contact")({
  head: () => ({
    meta: [
      { title: "Contact — Hospitality Core" },
      { name: "description", content: "Reach the property directly." },
      { property: "og:title", content: "Contact — Hospitality Core" },
    ],
  }),
  component: ContactPage,
});

// A real message straight to the property's own staff notification feed
// (see publicRoutes.ts's /public/contact) — not a form that disappears
// into nowhere. No fabricated address/phone/email here either: this
// system doesn't track those fields for a tenant yet, so nothing is
// invented to fill the space.
function ContactPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  const send = useMutation({
    mutationFn: () =>
      sendContactMessage({ name, email: email || undefined, phone: phone || undefined, message }),
    onError: (err) =>
      setError(err instanceof ApiError ? err.message : "Could not send your message."),
  });

  return (
    <SiteShell>
      <PageHero eyebrow="Contact" title="We answer, always." image={heroLobby} />
      <section className="container-page py-32 grid gap-16 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <div className="eyebrow">Enquiries</div>
          <h2 className="display-md mt-4">Tell us how we can help.</h2>

          {send.isSuccess ? (
            <div className="mt-10 flex flex-col items-start gap-3 bg-card border border-hairline p-8">
              <CheckCircle2 className="h-8 w-8 text-primary" />
              <p className="font-display text-xl">Message sent.</p>
              <p className="text-sm text-subtle">The team will get back to you shortly.</p>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setError(null);
                send.mutate();
              }}
              className="mt-10 grid gap-6"
            >
              <Field label="Full name" value={name} onChange={setName} required />
              <Field label="Email" type="email" value={email} onChange={setEmail} />
              <Field label="Phone" value={phone} onChange={setPhone} />
              <Field label="Message" textarea value={message} onChange={setMessage} required />
              {error && <p className="text-sm text-destructive">{error}</p>}
              <button
                type="submit"
                disabled={send.isPending || !name || !message}
                className="btn-primary self-start mt-2 disabled:opacity-50"
              >
                {send.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Send enquiry
              </button>
            </form>
          )}
        </div>
        <aside className="lg:pl-8">
          <div className="border-t border-hairline py-6 flex items-start gap-4">
            <div className="text-primary mt-1">
              <MessageCircle className="h-4 w-4" />
            </div>
            <div>
              <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">Direct line</div>
              <div className="mt-1 text-subtle leading-relaxed">
                Send a message and the property's own front desk will respond directly — there's no
                call centre in between.
              </div>
            </div>
          </div>
        </aside>
      </section>
    </SiteShell>
  );
}

function Field({
  label,
  type = "text",
  textarea = false,
  value,
  onChange,
  required = false,
}: {
  label: string;
  type?: string;
  textarea?: boolean;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
}) {
  return (
    <label className="block border-b border-foreground/60 pb-2">
      <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">{label}</span>
      {textarea ? (
        <textarea
          rows={4}
          required={required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-2 w-full bg-transparent outline-none font-display text-xl resize-none"
        />
      ) : (
        <input
          type={type}
          required={required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-2 w-full bg-transparent outline-none font-display text-xl"
        />
      )}
    </label>
  );
}
