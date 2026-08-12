import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { PageHero } from "@/components/site/PageHero";
import { listPublicFaqs } from "@/lib/api/public";

import heroLobby from "@/assets/hero-lobby.jpg";

export const Route = createFileRoute("/$tenantSlug/guest/faq")({
  head: () => ({
    meta: [
      { title: "FAQ — Hospitality Core" },
      { name: "description", content: "Answers to what guests ask most." },
    ],
  }),
  component: FaqPage,
});

function FaqPage() {
  const faqs = useQuery({ queryKey: ["public-cms", "faq"], queryFn: listPublicFaqs });

  return (
    <SiteShell>
      <PageHero
        eyebrow="Good to know"
        title="Frequently asked"
        intro="Answers to what guests ask most."
        image={heroLobby}
      />
      <section className="container-page py-32">
        {faqs.isLoading ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : (faqs.data ?? []).length === 0 ? (
          <p className="text-subtle max-w-xl">
            No FAQ has been published yet — reach out directly with any questions.
          </p>
        ) : (
          <div className="max-w-2xl divide-y divide-hairline">
            {(faqs.data ?? []).map((f) => (
              <div key={f.id} className="py-8">
                <h2 className="font-display text-xl">{f.question}</h2>
                <p className="mt-3 text-subtle leading-relaxed whitespace-pre-line">{f.answer}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </SiteShell>
  );
}
