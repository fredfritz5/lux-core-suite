import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, UtensilsCrossed } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { getMyRestaurantMenu } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/account/dining")({
  head: () => ({ meta: [{ title: "Dining — Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: DiningPage,
});

function DiningPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const menu = useQuery({
    queryKey: ["guest", "restaurant-menu"],
    queryFn: getMyRestaurantMenu,
    enabled: isReady,
    retry: false,
  });

  if (isLoading || !isReady) {
    return (
      <SiteShell>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  // Reachable if a guest bookmarks this page on a tenant that later
  // suspends or never installs the Restaurant business unit — the backend
  // 403s (requireGuestBusinessUnitActive), which is distinct from the
  // guest-auth-level 403 useRequireGuestAuth already handles above.
  const unavailable = menu.isError && menu.error instanceof ApiError && menu.error.status === 403;

  return (
    <SiteShell>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <UtensilsCrossed className="h-5 w-5 text-primary" />
          <div className="eyebrow">Dining</div>
        </div>
        <h1 className="display-lg mt-3">The menu, at a glance.</h1>
        <p className="mt-3 text-sm text-subtle">
          Browsing only for now — ask your server or call the front desk to order.
        </p>

        <div className="mt-12">
          {menu.isLoading ? (
            <div className="grid h-40 place-items-center">
              <Loader2 className="h-6 w-6 animate-spin text-subtle" />
            </div>
          ) : unavailable ? (
            <p className="text-sm text-subtle">This organization's restaurant isn't available right now.</p>
          ) : (menu.data ?? []).length === 0 ? (
            <p className="text-sm text-subtle">No menu published yet.</p>
          ) : (
            <div className="grid gap-16">
              {(menu.data ?? []).map((category) => (
                <div key={category.id}>
                  <h2 className="font-display text-xl">{category.name}</h2>
                  {category.description && <p className="mt-1 text-sm text-subtle">{category.description}</p>}
                  <div className="mt-6 grid gap-6 md:grid-cols-2">
                    {category.items.map((item) => (
                      <div key={item.id} className="bg-card border border-hairline overflow-hidden">
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            className="h-40 w-full object-cover"
                            loading="lazy"
                          />
                        )}
                        <div className="p-6">
                          <div className="flex items-start justify-between gap-3">
                            <h3 className="font-display text-lg">{item.name}</h3>
                            <span className="shrink-0 font-semibold text-sm">{currency(item.price)}</span>
                          </div>
                          {item.description && <p className="mt-2 text-sm text-subtle">{item.description}</p>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </SiteShell>
  );
}
