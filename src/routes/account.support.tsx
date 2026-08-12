import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Mail, MessageCircle, Phone, ShieldAlert } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { getPublicFooter } from "@/lib/api/public";

export const Route = createFileRoute("/account/support")({
  head: () => ({
    meta: [{ title: "Support — Guest Portal" }, { name: "robots", content: "noindex" }],
  }),
  component: SupportPage,
});

function SupportPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const footer = useQuery({
    queryKey: ["public-cms", "footer"],
    queryFn: getPublicFooter,
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <SiteShell portal>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  const phone = footer.data?.contactPhone;
  const email = footer.data?.contactEmail;

  return (
    <SiteShell portal>
      <div className="pt-32 pb-24 container-page max-w-2xl">
        <div className="eyebrow">Support</div>
        <h1 className="display-lg mt-3">We're here, any hour.</h1>

        <div className="mt-12 grid gap-4">
          <a
            href="tel:reception"
            className="flex items-center gap-4 bg-card border border-hairline p-6 hover:border-primary/40 transition"
          >
            <Phone className="h-5 w-5 text-primary" />
            <div>
              <div className="font-medium">Reception</div>
              <div className="text-sm text-subtle">
                {phone ?? "Contact the front desk directly"}
              </div>
            </div>
          </a>

          {phone && (
            <a
              href={`tel:${phone}`}
              className="flex items-center gap-4 bg-card border border-destructive/30 p-6 hover:border-destructive transition"
            >
              <ShieldAlert className="h-5 w-5 text-destructive" />
              <div>
                <div className="font-medium">Emergency</div>
                <div className="text-sm text-subtle">Call reception immediately — {phone}</div>
              </div>
            </a>
          )}

          {phone && (
            <a
              href={`https://wa.me/${phone.replace(/[^0-9]/g, "")}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-4 bg-card border border-hairline p-6 hover:border-primary/40 transition"
            >
              <MessageCircle className="h-5 w-5 text-primary" />
              <div>
                <div className="font-medium">WhatsApp</div>
                <div className="text-sm text-subtle">{phone}</div>
              </div>
            </a>
          )}

          {email && (
            <a
              href={`mailto:${email}`}
              className="flex items-center gap-4 bg-card border border-hairline p-6 hover:border-primary/40 transition"
            >
              <Mail className="h-5 w-5 text-primary" />
              <div>
                <div className="font-medium">Email</div>
                <div className="text-sm text-subtle">{email}</div>
              </div>
            </a>
          )}

          {!phone && !email && (
            <p className="text-sm text-subtle">
              The property hasn't added contact details yet — ask at the front desk.
            </p>
          )}
        </div>
      </div>
    </SiteShell>
  );
}
