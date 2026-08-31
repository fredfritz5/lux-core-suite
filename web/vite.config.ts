// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// VITE_BASE_PATH: unset by default (real deployments own their whole
// domain, served from "/"). Only ever set explicitly, for a temporary
// side-by-side preview under a sub-path of an already-live domain — see
// src/router.tsx's matching basepath. Must be exported into the shell
// before building (this file runs in plain Node, not through Vite's own
// .env loading), same as every other env var this project's deploy steps
// already export explicitly rather than rely on ambient dotenv loading.
const basePath = process.env.VITE_BASE_PATH;

export default defineConfig({
  ...(basePath ? { vite: { base: basePath } } : {}),
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  // Matches main's own vite.config.ts (and what production's PM2 process
  // actually expects: script "web/build/server/index.mjs") — this branch
  // was previously set to Nitro's "vercel" preset, a leftover from an
  // earlier plan to deploy the frontend to Vercel rather than the
  // self-hosted server this project actually runs on. "node-server" builds
  // a plain, standalone Node process PM2 can run directly, same as the
  // live site already does; output.dir pins the build to build/, since
  // Nitro's own default output location differs from what PM2 is
  // configured to point at.
  nitro: {
    preset: "node-server",
    output: { dir: "build" },
  },
});
