// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

export default defineConfig({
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
