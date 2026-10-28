# WP-8C browser acceptance (isolated stack only)

`seed.ts` creates FICTIONAL organizations (a two-branch hotel group and a standalone Restaurant) in the **disposable test database**.
`accept.mjs` drives Chrome with `playwright-core` and checks the eleven WP-8C scenarios (owner sign-in, manager views/assigns/revokes a role,
effective workspace updates without re-login, restaurant-only user, two-role user, cross-branch and cross-unit refusals, refused assignment
requests, 375 px navigation). It writes screenshots to `shots/` and results to `accept-results.json`.

**Never run this against production** — it creates users and changes role assignments.

Not a project dependency: `playwright-core` is installed in a scratch folder outside the repository (`npm i playwright-core`), and the
installed Google Chrome is used (`channel: "chrome"`), so no browser download is needed.

1. Start the isolated backend (test DB, workers off, integrations disabled, random JWT secret) on port 4012 and the frontend on 8093
   (`VITE_API_URL=http://localhost:4012 bunx vite --port 8093 --host 127.0.0.1`).
2. Seed: run `seed.ts` with `tsx` from `backend/` with only the TEST database url as `DATABASE_URL` (it writes `seed-out.json`).
3. `node accept.mjs` (expects `seed-out.json` next to it; imports `playwright-core`).

Result of the recorded run (2026-10-28): 14 checks, 14 passed. The first run found a real defect (a restricted login with several
branches was sent to the "no workspace" page after sign-in); fixed in `web/src/lib/post-auth-routing.ts`.
