import { createFileRoute } from "@tanstack/react-router";
import { UtensilsCrossed } from "lucide-react";
import { MenuOrderingPage } from "@/components/guest/MenuOrderingPage";

// Previously browsing-only. The restaurant's real menu, cart, and order
// pipeline (getMyHotelMenu / placeMyKitchenOrder / listMyKitchenOrders)
// already existed and was already proven working end-to-end by Room
// Service — this page was the only guest-facing gap, not the backend.
export const Route = createFileRoute("/account/dining")({
  head: () => ({ meta: [{ title: "Dining | Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <MenuOrderingPage
      icon={<UtensilsCrossed className="h-5 w-5 text-primary" />}
      eyebrow="Dining"
      heading="Order from the restaurant."
      emptyCartHint="Add items from the menu — billed straight to your room."
    />
  ),
});
