import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    // Matches vite.config.ts's VITE_BASE_PATH — unset in every real
    // deployment (a real domain owns its whole address, "/"). Only set
    // for a temporary side-by-side preview under a sub-path of an
    // already-live domain.
    basepath: import.meta.env.VITE_BASE_PATH || undefined,
  });

  return router;
};
