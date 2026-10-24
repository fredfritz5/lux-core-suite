export type InventorySection = "units" | "types" | "eligibility" | "buildings";

const ITEMS: Array<{ id: InventorySection; label: string; href: string }> = [
  { id: "units", label: "Accommodation Units", href: "/dashboard/accommodation/units" },
  { id: "types", label: "Unit Types", href: "/dashboard/accommodation/unit-types" },
  { id: "eligibility", label: "Where this unit can be rented", href: "/dashboard/accommodation/eligibility" },
  { id: "buildings", label: "Buildings & Locations", href: "/dashboard/accommodation/buildings" },
];

export function InventorySectionNav({ active }: { active: InventorySection }) {
  return (
    <nav aria-label="Accommodation inventory sections" className="mt-4 flex flex-wrap gap-2">
      {ITEMS.map((item) => {
        const selected = active === item.id;
        return <a key={item.id} href={item.href} aria-current={selected ? "page" : undefined} className={`rounded-md border px-3 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${selected ? "border-primary bg-primary-soft text-primary" : "border-hairline hover:border-primary/50"}`}>{item.label}</a>;
      })}
    </nav>
  );
}
