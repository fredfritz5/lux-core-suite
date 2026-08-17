import { Router, type RequestHandler } from "express";

// Express's own router-matching internals, walked read-only. Not part of
// the public Router type, but a stable, long-established shape (the same
// one tools like express-list-routes rely on).
interface ExpressRouteLayer {
  route?: { path: string | string[]; methods: Record<string, boolean> };
}

// Why this exists, not the obviously-simpler `router.use(middleware); router.use(wrappedRouter);`:
// a bare `.use(middleware)` has no path filter, so it matches and runs for
// *every* request that reaches it — not just the paths wrappedRouter itself
// defines. That's invisible as long as wrappedRouter is the only thing
// mounted at that point in the app, but every router here is mounted at
// the app root (no path prefix) alongside many others in server.ts's
// registration order. A bare `.use()` gate therefore also intercepts every
// *other*, unrelated router mounted later — found the hard way: gating
// Accommodation's routes this way made GET /my-permissions and GET /roles
// (registered later in server.ts, nothing to do with Accommodation) 403
// for any tenant without Accommodation installed, and gating the Guest
// Portal this way would have made every staff route registered after it
// (permissions, roles, media, CMS, ...) reject every staff session outright
// (different cookie name, so requireGuestAuth would always see "no guest
// session" and 401 first).
//
// The fix: introspect router's own registered routes and re-register
// `middlewares` scoped to exactly those path+method pairs. A request
// aimed at some other, unrelated router never touches these middlewares
// at all — Express's own path matching short-circuits before they'd run.
export function gateRouterPaths(router: Router, ...middlewares: RequestHandler[]): Router {
  const gated = Router();
  const stack = (router as unknown as { stack: ExpressRouteLayer[] }).stack;

  for (const layer of stack) {
    const route = layer.route;
    if (!route) continue;
    const paths = Array.isArray(route.path) ? route.path : [route.path];
    const methods = Object.keys(route.methods) as ("get" | "post" | "patch" | "put" | "delete")[];
    for (const path of paths) {
      for (const method of methods) {
        gated[method](path, ...middlewares);
      }
    }
  }

  gated.use(router);
  return gated;
}
