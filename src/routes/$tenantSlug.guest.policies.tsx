import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { PageHero } from "@/components/site/PageHero";
import { listPublicPolicies } from "@/lib/api/public";

import heroLobby from "@/assets/hero-lobby.jpg";

export const Route = createFileRoute("/$tenantSlug/guest/policies")({
  head: () => ({
    meta: [
      { title: "Policies — Hospitality Core" },
      { name: "description", content: "Check-in, cancellation, and house policies." },
    ],
  }),
  component: PoliciesPage,
});

function PoliciesPage() {
  const policies = useQuery({ queryKey: ["public-cms", "policies"], queryFn: listPublicPolicies });

  return (
    <SiteShell>
      <PageHero
        eyebrow="Good to know"
        title="Policies"
        intro="Check-in, cancellation, and house policies."
        image={heroLobby}
      />
      <section className="container-page py-32">
        {policies.isLoading ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : (policies.data ?? []).length === 0 ? (
          <p className="text-subtle max-w-xl">
            This property hasn't published its policies yet — reach out directly with any questions.
          </p>
        ) : (
          <div className="max-w-2xl space-y-16">
            {(policies.data ?? []).map((p) => (
              <article key={p.id}>
                <h2 className="display-md">{p.title}</h2>
                <p className="mt-4 text-subtle text-lg leading-relaxed whitespace-pre-line">
                  {p.body}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>
    </SiteShell>
  );
}
