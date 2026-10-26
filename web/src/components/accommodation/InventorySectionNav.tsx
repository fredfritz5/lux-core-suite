export type InventorySection = "units" | "types";

const ITEMS: Array<{ id: InventorySection; label: string; href: string }> = [
  { id: "units", label: "Rooms", href: "/dashboard/accommodation/units" },
  { id: "types", label: "Room Types", href: "/dashboard/accommodation/unit-types" },
];

export function InventorySectionNav({ active }: { active: InventorySection }) {
  return (
    <nav aria-label="Rooms and room types" className="mt-4 flex flex-wrap gap-2">
      {ITEMS.map((item) => {
        const selected = active === item.id;
        return <a key={item.id} href={item.href} aria-current={selected ? "page" : undefined} className={`rounded-md border px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${selected ? "border-primary bg-primary/10 font-semibold" : "border-hairline hover:bg-muted"}`}>{item.label}</a>;
      })}
    </nav>
  );
}
