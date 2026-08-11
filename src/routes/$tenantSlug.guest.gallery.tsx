import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Camera, Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { PageHero } from "@/components/site/PageHero";
import { listPublicMedia, mediaUrl } from "@/lib/api/public";
import { useScrollReveal } from "@/hooks/use-scroll-reveal";

import heroAerial from "@/assets/hero-aerial.jpg";

export const Route = createFileRoute("/$tenantSlug/guest/gallery")({
  head: () => ({
    meta: [
      { title: "Gallery — Hospitality Core" },
      { name: "description", content: "A visual walk through the property." },
      { property: "og:title", content: "Gallery — Hospitality Core" },
    ],
  }),
  component: GalleryPage,
});

function GalleryPage() {
  const media = useQuery({
    queryKey: ["public", "media", "GALLERY"],
    queryFn: () => listPublicMedia({ category: "GALLERY" }),
  });
  const images = media.data ?? [];
  const gridRef = useScrollReveal<HTMLDivElement>([images.length]);

  return (
    <SiteShell>
      <PageHero eyebrow="Gallery" title="The house, in pictures." image={heroAerial} />
      <section className="container-page py-24">
        {media.isLoading ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : images.length === 0 ? (
          <div className="mx-auto max-w-md py-16 text-center">
            <div className="mx-auto grid h-16 w-16 place-items-center rounded-full border border-hairline">
              <Camera className="h-6 w-6 text-subtle" />
            </div>
            <p className="mt-6 text-subtle">
              The property hasn't uploaded any photos yet. Check back soon, or ask directly for a look
              around.
            </p>
          </div>
        ) : (
          <div ref={gridRef} className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {images.map((asset, i) => (
              <div
                key={asset.id}
                className={`relative overflow-hidden ${
                  i % 5 === 0 ? "row-span-2 aspect-[3/4] md:aspect-auto" : "aspect-[4/5]"
                }`}
              >
                <img
                  src={mediaUrl(asset)}
                  alt={asset.altText ?? ""}
                  loading="lazy"
                  className="h-full w-full object-cover hover:scale-105 transition-transform duration-[1400ms]"
                />
              </div>
            ))}
          </div>
        )}
      </section>
    </SiteShell>
  );
}
