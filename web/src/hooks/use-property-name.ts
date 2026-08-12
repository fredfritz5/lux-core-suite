import { useQuery } from "@tanstack/react-query";
import { listPublicProperties } from "@/lib/api/public";

// Every guest-site page needs the real property name for its header/
// footer/copy — shares the same query key as every other page that fetches
// it, so React Query serves it from cache rather than refetching per page.
export function usePropertyName(): string {
  const properties = useQuery({
    queryKey: ["public", "properties"],
    queryFn: listPublicProperties,
  });
  return properties.data?.[0]?.name ?? "This property";
}
