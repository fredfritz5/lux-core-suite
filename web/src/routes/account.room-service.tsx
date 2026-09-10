import { createFileRoute } from "@tanstack/react-router";
import { UtensilsCrossed } from "lucide-react";
import { MenuOrderingPage } from "@/components/guest/MenuOrderingPage";

export const Route = createFileRoute("/account/room-service")({
  head: () => ({ meta: [{ title: "Room Service | Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <MenuOrderingPage
      icon={<UtensilsCrossed className="h-5 w-5 text-primary" />}
      eyebrow="Room Service"
      heading="Order to your room."
      emptyCartHint="Add items from the menu."
    />
  ),
});
