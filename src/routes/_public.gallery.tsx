import { createFileRoute } from "@tanstack/react-router";
import { Camera } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { usePropertyName } from "@/hooks/use-property-name";

export const Route = createFileRoute("/_public/gallery")({
  head: () => ({ meta: [{ title: "Gallery" }] }),
  component: Gallery,
});

// No photo library exists in this system yet — an honest "not yet
// available" page beats a grid of stock photos pretending to be this
// specific property.
function Gallery() {
  const propertyName = usePropertyName();
  return (
    <div className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} />
      <section className="container-luxe pt-40 pb-32 text-center">
        <div className="eyebrow">Gallery</div>
        <h1 className="display-2 mt-4">Photos, coming soon.</h1>
        <div className="mx-auto mt-10 grid h-20 w-20 place-items-center rounded-full border border-border">
          <Camera className="h-7 w-7 text-muted-foreground" />
        </div>
        <p className="mx-auto mt-8 max-w-md text-muted-foreground">
          {propertyName} hasn't uploaded a photo gallery yet. Check back soon, or ask the property directly
          for a look around.
        </p>
      </section>
      <SiteFooter propertyName={propertyName} />
    </div>
  );
}
