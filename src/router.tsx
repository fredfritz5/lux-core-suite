import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // Without a staleTime, every remount (navigating away and back to a page)
  // refetches from scratch and shows the loading spinner again, even when
  // the data is a few seconds old — this was the main source of the
  // "lagging" feel when clicking around the admin console. 30s is long
  // enough to make navigation feel instant, short enough that real changes
  // (a new reservation, a payment) still show up on the next natural visit.
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 30_000,
  });

  return router;
};
