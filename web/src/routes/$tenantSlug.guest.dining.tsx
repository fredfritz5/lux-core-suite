import { createFileRoute, Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Clock, ImageOff, Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { PageHero } from "@/components/site/PageHero";
import {
  listPublicFacilities,
  listPublicMedia,
  listPublicMenuItems,
  mediaUrl,
} from "@/lib/api/public";
import { currency } from "@/lib/format";
import { useScrollReveal } from "@/hooks/use-scroll-reveal";
import dining from "@/assets/dining.jpg";
import type { MenuItem, MenuItemCategory } from "@/lib/api/types";

export const Route = createFileRoute("/$tenantSlug/guest/dining")({
  head: () => ({
    meta: [
      { title: "Dining — Hospitality Core" },
      { name: "description", content: "Dining at the property." },
      { property: "og:title", content: "Dining — Hospitality Core" },
    ],
  }),
  component: DiningPage,
});

const CATEGORY_LABEL: Record<MenuItemCategory, string> = {
  FOOD: "Food",
  BEVERAGE: "Beverages",
  OTHER: "More",
};

function DiningPage() {
  const { tenantSlug } = useParams({ strict: false }) as { tenantSlug?: string };
  const bookHref: string = `/${tenantSlug}/guest/book`;

  const facilities = useQuery({
    queryKey: ["public", "facilities"],
    queryFn: () => listPublicFacilities(),
  });
  const facility = (facilities.data ?? []).find((f) => f.type === "RESTAURANT_TABLE");
  const menu = useQuery({
    queryKey: ["public", "menu-items"],
    queryFn: () => listPublicMenuItems(),
  });
  const items = menu.data ?? [];

  return (
    <SiteShell>
      <PageHero
        eyebrow="Restaurant"
        title="Dining."
        intro="A table set aside, whenever you'd like one."
        image={dining}
      />

      {facility && (
        <section className="container-page pt-32 pb-16 border-b border-hairline">
          <div className="flex flex-wrap items-baseline justify-between gap-6">
            <div>
              <div className="eyebrow">Reservation</div>
              <h2 className="display-md mt-3">{facility.name}</h2>
              {facility.description && (
                <p className="mt-2 max-w-xl text-subtle">{facility.description}</p>
              )}
            </div>
            <Link to={bookHref} className="btn-primary shrink-0">
              Reserve a table
            </Link>
          </div>
        </section>
      )}

      <section className={`container-page pb-32 ${facility ? "pt-16" : "pt-32"}`}>
        <div className="eyebrow">On the menu</div>
        <h2 className="display-md mt-3">A taste of what's ahead.</h2>
        <p className="mt-3 max-w-xl text-subtle">
          Everything below is ready to order from your room once you're checked in — browse now,
          order later.
        </p>

        {menu.isLoading ? (
          <div className="mt-16 grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : items.length === 0 ? (
          <p className="mt-12 text-subtle">The menu isn't published yet — check back soon.</p>
        ) : (
          (["FOOD", "BEVERAGE", "OTHER"] as MenuItemCategory[]).map((cat) => {
            const group = items.filter((m) => m.category === cat);
            if (group.length === 0) return null;
            return <MenuCategorySection key={cat} label={CATEGORY_LABEL[cat]} items={group} />;
          })
        )}
      </section>
    </SiteShell>
  );
}

// Its own component (not inlined in the parent's .map()) because the
// scroll-reveal hook needs one stable ref per grid — hooks can't be called
// from inside a .map() callback directly.
function MenuCategorySection({ label, items }: { label: string; items: MenuItem[] }) {
  const gridRef = useScrollReveal<HTMLDivElement>([items.length]);

  return (
    <div className="mt-14">
      <h3 className="font-display text-2xl">{label}</h3>
      <div ref={gridRef} className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <MenuShowcaseCard key={item.id} item={item} />
        ))}
      </div>
    </div>
  );
}

// Purely informational — no cart, no "add" button. Ordering for real only
// ever happens inside the Guest Portal, post check-in
// (account.room-service.tsx), where an active reservation is enforced
// server-side. This is the "here's what you can look forward to" preview.
function MenuShowcaseCard({ item }: { item: MenuItem }) {
  const media = useQuery({
    queryKey: ["public-media", "MENU_ITEM", item.id],
    queryFn: () => listPublicMedia({ category: "MENU_ITEM", linkedToId: item.id }),
  });
  const photo = media.data?.[0];

  return (
    <div className="group">
      <div className="relative aspect-[4/3] overflow-hidden bg-stone">
        {photo ? (
          <img
            src={mediaUrl(photo)}
            alt={item.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-105"
          />
        ) : (
          <div className="grid h-full w-full place-items-center">
            <ImageOff className="h-6 w-6 text-subtle" />
          </div>
        )}
      </div>
      <div className="mt-4 flex items-start justify-between gap-3">
        <h4 className="font-display text-lg leading-tight">{item.name}</h4>
        <span className="shrink-0 text-sm font-medium tabular-nums text-subtle">
          {currency(item.price)}
        </span>
      </div>
      {item.shortDescription && (
        <p className="mt-1.5 text-sm text-subtle">{item.shortDescription}</p>
      )}
      {item.prepTimeMinutes && (
        <div className="mt-2 flex items-center gap-1 text-[11px] text-subtle">
          <Clock className="h-3 w-3" /> {item.prepTimeMinutes} min
        </div>
      )}
    </div>
  );
}
