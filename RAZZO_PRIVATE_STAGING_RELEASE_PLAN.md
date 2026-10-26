# Razzo — Private Staging Release Plan (v2: after P-Pilot-2 hardening)

**Prepared:** 2026-10-26 · **Status: HARDENED, TESTED AND REHEARSED LOCALLY. NOTHING IS DEPLOYED, PUSHED, MERGED, MIGRATED ON A SHARED DATABASE, OR CHANGED IN DNS/CLOUDFLARE.**
Evidence labels: **tested** = an automated test or a measured run on this machine; **rehearsed** = executed against a throwaway database/process here; **prepared** = commands written for review but never run, because the target does not exist yet.

---

## 1. Release branch readiness

| Item | State |
|---|---|
| Branch | `release/accommodation-pilot-staging` (local only, not pushed) |
| Base | `ea2b10e` (UX-0…UX-5 + Import-II), plus the P-Pilot-1 documentation commit `a4c5b2c`, plus the P-Pilot-2 hardening commit `ef38f69` |
| Application code and migrations | All Accommodation work and all **125 migrations** (118 on the production branch + 7 new) are present. The hardening commit adds **no migration**. |
| Relation to production | `origin/epic-1-business-platform` (`902fcab`) is an ancestor; the release is ahead of it. |
| Production unchanged | **Verified:** `origin/epic-1-business-platform` is still `902fcab` (last moved 15 Oct, before this work); the local `epic-1-business-platform` is still `024fcb7`; `scripts/deploy.sh` and `.github/workflows/ci.yml` are byte-identical to the production branch's copies; `deploy.sh` still pulls `epic-1-business-platform`, which this branch does not touch; the three Git remotes are unchanged. No production server, DNS record, Cloudflare setting or credential was accessed. |
| Not included on purpose | the unrelated branches; untracked planning documents; `ux-audit-screenshots/`. Your uncommitted `server.ts` worker guard on the working branch is **superseded** by the hardened version in this release (§2); it was not committed there. |

---

## 2. What the hardening commit does

All of it is **opt-in and defaults to today's behaviour**: an environment that sets none of the new variables (production today) starts and behaves exactly as before.

| New variable | Values | Effect |
|---|---|---|
| `INTEGRATIONS_MODE` | unset / `live` (default) · `disabled` | `disabled` switches off, fail-closed, every route to the outside world (below). Payment, media and e-mail credentials are not required, and are ignored if present. |
| `BACKGROUND_WORKERS_ENABLED` | unset / `true` · `false` | `false` stops the event dispatcher, the reservation/notification/guest/automation subscribers, the hold sweeper and the calendar poller. |
| `RAZZO_ENVIRONMENT` | unset · `development` · `staging` · `production` | `staging` makes the process **refuse to start** unless integrations are disabled, a cookie prefix is set and the signing secret is strong. |
| `SESSION_COOKIE_PREFIX` | e.g. `stg_` | Prepended to all three session cookie names. |
| `SESSION_COOKIE_HOST_ONLY` | `true` | Session cookies carry no `Domain`, so a browser returns them only to the exact host that set them. |

Parsing is **strict**: `INTEGRATIONS_MODE=disable`, `BACKGROUND_WORKERS_ENABLED=False` or an unknown environment name stops the server at startup instead of silently meaning "on".

### 2.1 Real-world side effects: where each is closed (tested)

| Surface | Closed by | Behaviour when disabled |
|---|---|---|
| Card / M-Pesa payment initiation (`initiateMpesaPayment`, `initiateGatewayPayment`) | Gate as the **first statement**, before any database write | `503 INTEGRATION_DISABLED`. **No PENDING payment row and no audit row is created** (asserted by count). |
| Subscription checkout | Gate before the attempt row / `PAYMENT_PENDING` invoice | 503; nothing written |
| Razzo Pay client (create / read / refund / token refresh) and the direct M-Pesa STK push | Gate at the lowest level (`request`, `refreshTokens`, `getCredentialRow`, `getAccessToken`, `initiateStkPush`) | rejected before any request is built or credential read |
| Razzo Pay payment webhook | Refuses before any signature logic | 503. With a blank secret the signature is `HMAC("")`, which anyone can compute; a test proves a forged blank-secret delivery is **accepted** if the gate is removed and rejected with it |
| Refunds | Gateway call precedes the local write (already so); cash refunds never touch the gateway | gateway refund → 503; **cash refund still works** |
| E-mail (`sendEmail`) | Returns `{ delivered:false, error }` (the contract every caller already handles); no transport is created | nothing sent |
| Photo/video upload **and delete** on the remote store | Upload gate; delete returns a rejected promise so the caller's `.catch` keeps the local-row deletion working | remote store never contacted |
| AI assistant (LLM adapters) | Gate before any provider adapter or key is touched | 503 |
| External calendar polling (OTA) | Poller refuses to start; `syncAllChannels` gated | no outbound feed fetch |
| Notifications SMS channel | Already a console-only adapter (no real SMS exists) | unchanged |
| Legacy direct-Daraja M-Pesa callback | Already retired by the 2026-10-15 hotfix | unchanged |
| Everything above, end to end | A recording spy on `fetch`, `nodemailer`, `cloudinary` and `node-ical` | **zero outbound calls** across the test |

### 2.2 Cookie and signing-secret isolation (tested)
- Cookie names become `stg_hc_session`, `stg_hc_guest_session`, `stg_hc_super_session`; with the prefix unset they stay `hc_session`, `hc_guest_session`, `hc_super_session` (existing production sessions keep working — asserted).
- Host-only cookies carry no `Domain` attribute (asserted on the real `Set-Cookie` header).
- Collision case proven: a browser holding **both** a production-named cookie and the staging cookie still logs in correctly; a valid token under the production cookie name is not read; a token signed with a different secret is rejected.
- Startup refuses a staging `JWT_SECRET` that is shorter than 32 characters or looks like a placeholder. The code cannot compare it with production's secret (it never sees it); the runbook generates it on the staging server.

### 2.3 Audit findings worth knowing (not all fixed here)
1. **Blank webhook secret is forgeable.** In *live* mode `RAZZO_PAY_WEBHOOK_SECRET` is optional, and an unset secret makes signature verification `HMAC("")`, which an attacker can compute. The handler re-fetches the payment from Razzo Pay before acting, so an attacker cannot inject an amount or status, but could trigger re-checks. I closed it for disabled mode only; changing live behaviour could break production if its secret is blank, so it is raised for your decision.
2. **Media delete was an ungated outbound call** (found because a test failed under load); now gated.
3. **The developer test environment makes live-mode outbound calls** (e.g. the WP-3 media delete test calls the Cloudinary client with the placeholder credentials in `.env`). I verified the five integration values in that `.env` are one identical placeholder, not real credentials. Recommend mocking the client in tests.
4. **No `trust proxy`** is configured, so behind Nginx every user appears to come from 127.0.0.1 and the per-IP upload rate limit (60 per 15 minutes) is shared by all users. Harmless for a pilot; fix before production.

---

## 3. Staging domain and cookie strategy (recommendation)

**Recommended: a separate registrable domain for staging** (any domain the company owns that is not under production's parent domain), served from **one host** with the API on the same origin at `/api/`. Then set `SITE_DOMAIN`, `FRONTEND_URL` and both build-time variables to that host.

Why: with a separate domain, staging and production share **nothing** at the browser level, and a script on staging can never act with a production session.

**Acceptable fallback if no second domain is available:** a one-level sibling host under production's parent domain (for example a name like `staging-<something>.<parent>`), *relying on the code now in this release*: prefix `stg_` + host-only cookies + staging-only signing secret. This gives the isolation you asked for (tested above): the browser sends production's `Domain=.<parent>` cookie to the staging host, but staging neither reads nor overwrites it, and staging's own cookie is never sent to production. **Residual risk of the fallback:** production's CORS allows any host under its parent domain, so a bug (for example a cross-site-scripting flaw) in the *staging* site could make credentialed requests to the *production* API using a logged-in user's production cookie. That is the reason a separate domain remains the recommendation.

Not recommended: sharing the parent domain **and** the default cookie names; the release now refuses to start in that configuration.

I did not choose a domain and did not touch DNS or Cloudflare.

---

## 4. Server resource recommendation

### 4.1 What was measured (this machine, Windows host, Node 22; indicative, not a benchmark)

Measured here with the **compiled** production artifacts started exactly as the runbook starts them (staging configuration, workers off). Windows host, so treat as indicative, not as a benchmark; items marked *estimate* were not measured.

| Component | Figure | Basis |
|---|---|---|
| Backend process (`node dist/server.js`) | **117 MB** working set (157 MB private) after 2 sign-ups, a 50-unit load and a 30-unit import | measured |
| Backend, dev mode with workers on and a 500-row import | 226 MB | measured earlier (`tsx`, not the compiled build) |
| Frontend server (`node build/server/index.mjs`) | **61–63 MB** idle and after 15 page renders | measured (heavy real traffic not tested) |
| PostgreSQL | **39 MB** idle (dev container) · 60 MB (shadow) · 145 MB (test, after heavy use); defaults `shared_buffers` 128 MB, `max_connections` 100 | measured with `docker stats` |
| Redis | **8 MB** | measured |
| Nginx, `cloudflared`, PM2 daemon, OS | ≈ 150–250 MB together | *estimate* |
| **Steady state, whole stack** | **≈ 0.5 GB measured/estimated; plan for ≈ 0.9 GB** (budgets: backend 250–300 MB, frontend 150 MB, PostgreSQL 250 MB, Redis 30 MB, rest 200 MB) | sum |
| **Backend build** (`npm run build` = `tsc`) | **≈ 1,015 MB peak, 140 s** | measured |
| **Frontend build** (`vite build`) | **≈ 912 MB peak, 154 s** | measured (this is why `deploy.sh` sets `--max-old-space-size=896`) |
| Migration execution | 125 migrations replayed through `psql` in well under a minute; `prisma migrate deploy` itself adds the schema engine, roughly 100–200 MB | SQL replay measured; the Prisma runner *estimate* (it was blocked by the project's db-guard here) |
| Backup (`pg_dump -Fc`) | streams; memory negligible. The fixture dump was 658 KB; size scales with data. A restore check needs room for a second copy of the database temporarily | measured (fixture) / estimate |
| Disk | built output is small (backend `dist` 3.7 MB, frontend `build` 13 MB); `node_modules` for both apps is the bulk (budget about 1 GB; du timed out, not measured); plus the database and 14 days of dumps | partly measured |

**The finding that matters for sizing:** the running stack is small (well under 1 GB); the **builds** are what need memory, and each peaks near **1 GB**. That is why a 1 GB production-class box can only build at the very edge of failure, and why an on-box build on a 2 GB machine needs swap and strict sequencing.

### 4.2 What exists in the project's own infrastructure
- Production is one LXC container `razzo-stays`, **about 1 GB RAM, about 20 GB disk**, PM2 + Nginx + `cloudflared` + local PostgreSQL (`docs/Server_Documentation.md`). It was recorded running both programs at **about 230 MB combined** at the time of that document (older build).
- `scripts/deploy.sh` builds **on the server** with `NODE_OPTIONS=--max-old-space-size=896`, i.e. it already runs a build at the edge of that box.
- The repository has **no PM2 ecosystem file** and **no PostgreSQL/Redis tuning**; the Docker Compose file is for local development only (tmpfs databases).

### 4.3 Recommendation
**Do not assume 2 GB is safe for the whole stack plus an on-box build.** Recommended for private staging:

| Option | Spec | When |
|---|---|---|
| **Recommended** | **1 LXC, 4 GB RAM, 2 vCPU, 30 GB disk, 2 GB swap** — whole stack on one box, building on the box | Simplest; leaves headroom for build, migration and backup to overlap with a demo |
| Minimum | 2 GB RAM + 2 GB swap, **build off the box** (build locally or in CI and copy `backend/dist`, `web/build`) and **never run a migration, a backup and a demo build at once** | Only if hosting is tight |
| Not advised | Sharing the production container, or a 1 GB staging box | Staging and production would compete for memory, and the build alone peaks near 1 GB |

**Isolation from production:** a separate container (not a second PM2 pair on the production box), its own PostgreSQL and Redis inside it, its own tunnel and token, its own Access policy, its own secrets, and a separate registrable domain (§3). Nothing in staging may hold a credential that works against production.

---

## 5. Secrets and integrations plan

| Secret / setting | Where it comes from | Where it lives | Notes |
|---|---|---|---|
| `JWT_SECRET` | Generated **on the staging server** (`openssl rand -base64 48`) | `/etc/razzo-staging/backend.env` (root:service-group, mode 640) | Unique to staging; startup rejects short or placeholder values |
| Database passwords (`app_user`, `hc_migrator`), Redis password | Generated on the server | same file; also Postgres/Redis config | Never reused from any other environment |
| Cloudflare tunnel token | Created for a **new** staging tunnel | `/etc/cloudflared/` (as production does), not in the repository | Separate from production's tunnel |
| Cloudflare Access policy | Dashboard, e-mail allow-list | Cloudflare | Applied **before** the DNS record is published |
| Git read access for the server | A **read-only deploy key** for the repository | server user's `~/.ssh` | Needs approval S1 |
| M-Pesa, Razzo Pay, Cloudinary, e-mail, AI keys | **None** | — | `INTEGRATIONS_MODE=disabled`; not required and ignored if present. No fake value is invented to imitate a working service. |

**Enabling any integration in staging later** (for example a Razzo Pay *sandbox* account, or a staging mail relay restricted to named recipients) is a separate, approved change: the mode is currently all-or-nothing and `RAZZO_ENVIRONMENT=staging` refuses live mode. Per-integration switches would be a small follow-up if the pilot needs one.

---

## 6. Build and test results

| Check | Result |
|---|---|
| Backend `tsc --noEmit` | clean |
| **Clean** backend production build (`rm -rf dist; npm run build`) | exit 0, 140 s |
| **Clean** frontend production build (`rm -rf build; vite build`, staging-style `VITE_*` values) | exit 0, 154 s |
| Frontend unit tests (`bun test tests`) | **258 passed, 0 failed** |
| Frontend typecheck (`tsc --noEmit -p .`) | clean |
| New unit tests: strict parsing, loader modes, staging policy, cookie names/options (`runtimeMode.test.ts`) | **17 passed** |
| New integration tests: staging isolation, fail-closed side effects, cookie/secret isolation (`stagingIsolation.integration.test.ts`) | **14 passed**; mutation-checked (removing the payment early-gate or the webhook gate makes them fail; with the webhook gate removed a blank-secret forged signature was accepted with 200) |
| **Full backend suite**, reduced parallelism (`--maxWorkers=3`) | **37 files passed, 688 tests passed, 0 failed, 10 skipped** (pre-existing skips), exit 0 |
| Full backend suite, default parallelism (two earlier runs) | each had load-related fixture timeouts in different suites (WP-3 media Case 10 in one; three suites that failed to *start* in the other: 612 passed, 0 test failures, 86 skipped because they never started). Every affected file passes when run alone (76/76 for the three; Case 10 in 1.8 s) and the complete suite passes cleanly with reduced parallelism. These are Prisma's 5-second fixture-transaction limit under contention, a failure class this repository already documents. |
| Security-sensitive suites inside that run | WP-1 session revocation, WP-2 refund scope, WP-3 media scope, WP-4/5/6/7, WP-8A1/8B authorization and audit, PAY-01/PAY-03 payment hotfix, C1/C2 RLS, Import-I/II isolation: all passed |
| Compiled-artifact runtime proof | `node dist/server.js` started with **no** payment/media/e-mail/AI variables; `node build/server/index.mjs` served HTTP 200 |
| **Staging smoke test** against the compiled backend in staging configuration (`scripts/staging/staging-smoke.mjs`) | **13 / 13**: mode flags in `/health`; webhook 503; `stg_hc_session` HttpOnly, SameSite=Lax, `Secure`, no Domain; production-named cookie rejected; 12 + 8 units; 30-unit import preview 1.4 s / confirm 3.4 s; second organization sees nothing and gets 404 |
| Runbook database SQL, executed verbatim in a throwaway PostgreSQL 16 | ran without error; a **non-superuser** `hc_migrator` applied **125 / 125** migrations (166 tables, 160 forced-RLS); `app_user` is tenant-isolated and cannot create or drop tables |
| Production unchanged | verified (section 1) |

---

## 7. Deployment runbook — prepared for review, **not executed**

Placeholders: `<HOST>` the staging host name; `<COMMIT>` the approved release commit hash; `<REPO_URL>` the Git remote the server can read. Run as the service user `razzo-stg` unless a line starts with `sudo`.

### 7.0 Preconditions (all must be true)
Approvals S1–A5 in §10 given · domain decided · container provisioned per §4.3 · nothing below touches the production container.

### 7.1 Operating system and runtime
```bash
sudo apt-get update
sudo apt-get install -y nginx postgresql redis-server git curl ca-certificates openssl
psql --version            # must report 16.x — the migrations were rehearsed on PostgreSQL 16; add the PGDG repository if the distribution ships another major version
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs
sudo npm install -g pm2
sudo useradd -m -s /bin/bash razzo-stg
sudo mkdir -p /var/www/razzo-stg /etc/razzo-staging /home/razzo-stg/backups
sudo chown razzo-stg:razzo-stg /var/www/razzo-stg /home/razzo-stg/backups
sudo chown root:razzo-stg /etc/razzo-staging && sudo chmod 750 /etc/razzo-staging
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile   # skip if the container host already provides swap
```

### 7.2 Redis (loopback only, password, no eviction)
```bash
REDIS_PW=$(openssl rand -base64 24 | tr -d '/+=')          # keep it for the env file in 7.5
sudo sed -i 's/^# *bind .*/bind 127.0.0.1 -::1/' /etc/redis/redis.conf
echo "requirepass $REDIS_PW"            | sudo tee -a /etc/redis/redis.conf >/dev/null
echo "maxmemory 128mb"                  | sudo tee -a /etc/redis/redis.conf >/dev/null
echo "maxmemory-policy noeviction"      | sudo tee -a /etc/redis/redis.conf >/dev/null   # locks/streams must never be evicted
sudo systemctl restart redis-server && redis-cli -a "$REDIS_PW" ping
```

### 7.3 PostgreSQL roles and database (mirrors `backend/docker/init-hc/001-hc-roles-and-database.sh`)
The migrator needs `BYPASSRLS` because two migrations backfill rows across tenants while every table is under forced row-level security; the runtime role must **not** have it.
```bash
APP_PW=$(openssl rand -base64 24 | tr -d '/+='); MIG_PW=$(openssl rand -base64 24 | tr -d '/+=')
sudo -u postgres psql -v ON_ERROR_STOP=1 -v app_pw="$APP_PW" -v mig_pw="$MIG_PW" <<'SQL'
CREATE ROLE hc_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION BYPASSRLS PASSWORD :'mig_pw';
CREATE ROLE app_user    LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'app_pw';
CREATE DATABASE hospitality_core_staging OWNER postgres;
REVOKE ALL ON DATABASE hospitality_core_staging FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE hospitality_core_staging TO hc_migrator, app_user;
\connect hospitality_core_staging
CREATE EXTENSION IF NOT EXISTS btree_gist;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO hc_migrator;
GRANT USAGE ON SCHEMA public TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE hc_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE hc_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_user;
SQL
```
Small-box tuning (append to `/etc/postgresql/16/main/postgresql.conf`, then `sudo systemctl restart postgresql`): `shared_buffers = 128MB`, `max_connections = 40`, `work_mem = 4MB`, `maintenance_work_mem = 64MB`.

**Rehearsed (this package):** the SQL block above was extracted from this document and executed verbatim in a throwaway in-memory PostgreSQL 16. A **non-superuser** `hc_migrator` then applied all **125** migrations (166 tables, 160 under forced row-level security); `app_user` saw only its own tenant's rows (a second tenant and "no tenant context" saw none) and was refused `CREATE TABLE` and `DROP TABLE`. This closes the earlier caveat that the rehearsals ran as a superuser.

### 7.4 Code: exact commit, build-time variables, build
```bash
sudo -u razzo-stg git clone --branch release/accommodation-pilot-staging --single-branch <REPO_URL> /var/www/razzo-stg
cd /var/www/razzo-stg && git checkout --detach <COMMIT> && git rev-parse HEAD     # MUST print exactly <COMMIT>; stop if it does not
ls backend/prisma/migrations | grep -vc toml                                        # MUST print 125
# Backend
cd /var/www/razzo-stg/backend && npm ci && npx prisma generate && npm run build
# Frontend: VITE_* values are compiled INTO the bundle here — they are not read at runtime
cd /var/www/razzo-stg/web && npm install --include=dev
VITE_API_URL="https://<HOST>/api" VITE_SITE_DOMAIN="<HOST>" NODE_OPTIONS="--max-old-space-size=1536" npx vite build
test -f build/server/index.mjs && echo "frontend build OK"
```

### 7.5 Secrets file
```bash
sudo tee /etc/razzo-staging/backend.env >/dev/null <<EOF
NODE_ENV=production
RAZZO_ENVIRONMENT=staging
PORT=4101
INTEGRATIONS_MODE=disabled
BACKGROUND_WORKERS_ENABLED=false
SESSION_COOKIE_PREFIX=stg_
SESSION_COOKIE_HOST_ONLY=true
JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
SITE_DOMAIN=<HOST>
FRONTEND_URL=https://<HOST>
CROSS_SITE_COOKIES=false
DATABASE_URL=postgresql://app_user:${APP_PW}@127.0.0.1:5432/hospitality_core_staging?connection_limit=10&pool_timeout=30
DIRECT_DATABASE_URL=postgresql://hc_migrator:${MIG_PW}@127.0.0.1:5432/hospitality_core_staging
REDIS_URL=redis://:${REDIS_PW}@127.0.0.1:6379/0
EOF
sudo chown root:razzo-stg /etc/razzo-staging/backend.env && sudo chmod 640 /etc/razzo-staging/backend.env
ln -sf /etc/razzo-staging/backend.env /var/www/razzo-stg/backend/.env      # the backend reads .env from its working directory
unset APP_PW MIG_PW REDIS_PW                                               # keep secrets out of the shell
```
(`backend/.env.staging.example` documents every variable and what the startup checks enforce.)

### 7.6 Guarded migration (by hand, backup first — the project's rule)
```bash
sudo -u postgres pg_dump -Fc -d hospitality_core_staging > /home/razzo-stg/backups/pre_migrate_$(date +%Y%m%d_%H%M%S).dump   # empty on first run: still proves the path
cd /var/www/razzo-stg/backend
( set -a; . /etc/razzo-staging/backend.env; set +a; npx prisma migrate status )     # read it: expect 125 pending on a new database; anything unexpected on an existing one => STOP
( set -a; . /etc/razzo-staging/backend.env; set +a; npx prisma migrate deploy )
( set -a; . /etc/razzo-staging/backend.env; set +a; npx prisma migrate status )     # expect "Database schema is up to date"
```
Post-migration checks (expected from the rehearsal on an empty database):
```bash
sudo -u postgres psql -d hospitality_core_staging -Atc "select count(*) from _prisma_migrations where finished_at is not null"                         # 125
sudo -u postgres psql -d hospitality_core_staging -Atc "select count(*) filter (where relforcerowsecurity), count(*) from pg_class where relkind='r' and relnamespace='public'::regnamespace"   # 160 | 166
```
The 125-migration fresh install and the 118→125 upgrade were **rehearsed**; Prisma's own runner was blocked by the project's db-guard on this machine, so this is the first time it will run — which is why the first run is on an empty database after a backup.

### 7.7 Start the application (clean environment, so a stale shell variable cannot override the env file)
```bash
cd /var/www/razzo-stg/backend && env -i PATH="$PATH" HOME="$HOME" pm2 start dist/server.js --name razzo-stg-backend --time --max-memory-restart 450M
cd /var/www/razzo-stg/web     && env -i PATH="$PATH" HOME="$HOME" PORT=3100 pm2 start build/server/index.mjs --name razzo-stg-frontend --time --max-memory-restart 350M
pm2 save && sudo env PATH="$PATH" pm2 startup systemd -u razzo-stg --hp /home/razzo-stg
curl -fsS http://127.0.0.1:4101/health     # expect {"ok":true,"postgres":"connected","redis":"ready","environment":"staging","integrations":"disabled","workers":"disabled"}
curl -fsSI http://127.0.0.1:3100/ | head -1
```

### 7.8 HTTPS, reverse proxy and restricted access (**Cloudflare steps need approval S2; nothing here was run**)
```nginx
# /etc/nginx/sites-available/razzo-staging  (listens on loopback only; TLS is terminated at Cloudflare)
server {
  listen 127.0.0.1:8080;
  server_name _;
  client_max_body_size 6m;                       # Excel import limit is 5 MB
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto https;
  proxy_set_header X-Forwarded-For $remote_addr;
  location /api/ { proxy_pass http://127.0.0.1:4101/; proxy_read_timeout 120s; }   # trailing slash strips /api; confirm against production's vhost
  location /     { proxy_pass http://127.0.0.1:3100; }
}
```
`sudo ln -s /etc/nginx/sites-available/razzo-staging /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx`
Then, in the Cloudflare dashboard (by the approved administrator, in this order): (1) create a **new** tunnel with its own token and install it with `cloudflared service install <token>`; (2) route `<HOST>` → `http://127.0.0.1:8080`; (3) create a Cloudflare Access application for `<HOST>` with an **allow list of named e-mail addresses** and no bypass rule; (4) only then publish the DNS record. Confirm from a browser outside the allow-list that the site is unreachable. Set `ufw` to deny all inbound (the tunnel is outbound-only).

### 7.9 Backups and restore verification
```bash
sudo tee /usr/local/bin/razzo-stg-backup.sh >/dev/null <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
# Runs as root from cron (an unprivileged user cannot "sudo -u postgres" without a password prompt).
umask 077
d=/home/razzo-stg/backups; f="$d/hospitality_core_staging_$(date +%Y%m%d_%H%M%S).dump"
sudo -u postgres pg_dump -Fc -d hospitality_core_staging > "$f"
pg_restore -l "$f" > /dev/null                       # structural integrity check
chown razzo-stg:razzo-stg "$f"
find "$d" -name '*.dump' -mtime +14 -delete
echo "backup ok: $f ($(stat -c %s "$f") bytes)"
EOF
sudo chmod 750 /usr/local/bin/razzo-stg-backup.sh
echo '15 2 * * * root /usr/local/bin/razzo-stg-backup.sh >> /home/razzo-stg/backups/backup.log 2>&1' | sudo tee /etc/cron.d/razzo-stg-backup
sudo /usr/local/bin/razzo-stg-backup.sh      # run it once now and confirm it prints 'backup ok'
```
Restore verification — **run once by hand before anyone is invited, then weekly** (into a new scratch database, never over the live one):
```bash
f=$(ls -t /home/razzo-stg/backups/*.dump | head -1)
sudo -u postgres createdb hospitality_core_staging_restorecheck
sudo -u postgres pg_restore -d hospitality_core_staging_restorecheck --exit-on-error "$f"
for d in hospitality_core_staging hospitality_core_staging_restorecheck; do
  sudo -u postgres psql -d $d -At -c "select table_name||'='||(xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I', table_name), false, true, '')))[1]::text from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1" > /tmp/$d.counts
done
diff /tmp/hospitality_core_staging.counts /tmp/hospitality_core_staging_restorecheck.counts && echo "RESTORE VERIFIED: every table identical"
sudo -u postgres dropdb hospitality_core_staging_restorecheck
```
(The same dump → restore → row-count comparison was **rehearsed** here: 148 of 148 tables identical, RLS and policies preserved.) Copy dumps off the box on a schedule you approve; a backup on the same disk is not a backup.

### 7.10 Smoke tests (run from the server first, then through the tunnel)
```bash
curl -s http://127.0.0.1:4101/health                                                       # environment staging · integrations disabled · workers disabled
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://127.0.0.1:4101/payments/razzo-pay/webhook -H 'content-type: application/json' -d '{}'   # 503
```
Then run the scripted smoke test, which performs the same checks end to end (it creates two **fictional** organizations in the staging database; never run it against production):
```bash
cd /var/www/razzo-stg && node scripts/staging/staging-smoke.mjs http://127.0.0.1:8080/api scripts/staging stg_     # expect: SMOKE: 13 passed, 0 failed of 13
```
(It was run against the compiled backend in staging configuration here: 13 of 13.) Then in a browser, with **fictional data only**: register a fictional Owner → add 12 + 8 units → download the Accommodation template, upload, preview, confirm → open Units → sign out/in. In the browser's cookie view confirm the cookie is **`stg_hc_session`**, `HttpOnly`, `Secure`, with **no Domain**. Try to start a card/M-Pesa payment and confirm the plain "turned off in this environment" message and that no pending payment appears. Confirm a second fictional organization sees nothing of the first.

### 7.11 Rollback
- **Application:** `cd /var/www/razzo-stg && git checkout --detach <PREVIOUS_COMMIT>`, repeat 7.4 builds, `pm2 restart razzo-stg-backend razzo-stg-frontend`. The 7 new migrations are additive and older code ignores them, so no database rollback is needed.
- **Data:** restore the pre-migration or latest dump into a **new** database (7.9 commands), point `DATABASE_URL`/`DIRECT_DATABASE_URL` at it, restart. Never restore over the live database.
- **Emergency stop:** `pm2 stop razzo-stg-backend razzo-stg-frontend`, then set the Access policy to deny-all or remove the tunnel route. Production is unaffected by any of these steps.

---

## 8. Migrations
The release applies **7** migrations on top of the 118 already on the production branch (list, data-safety assessment and the full rehearsal results are unchanged from v1 of this plan and recorded in the UX report §16): `subscription_billing_ledger`, `wp8b_audit_log_and_payment_receiver`, `p2_accommodation_models_inventory`, `p2_unified_occupancy_ledger`, `p2_a3b_rate_plans`, `p2_a3b_commercial_policies`, `import_ii_execution`. Rehearsed on PostgreSQL 16: backup → restore (148/148 tables identical) → upgrade (backfills exact, nothing lost, RLS intact, no-double-booking and append-only audit still enforced) → fresh install (125/125; schema identical to the upgraded one) → legacy zero-night reservation tolerated.

**Approval request for the shared development database (`hospitality_core_dev`)** — unchanged, **not executed**, optional for staging: through the guarded wrapper from the working worktree's `backend/`: `npm run db:identify` → `npm run db:migrate:status -- --target dev` (read the list; stop if unexpected) → `npm run db:snapshot -- --target dev --label before-p2-import-ii` → `npm run db:restore:verify -- --snapshot <file>` (must report `ok: true`) → `npm run db:migrate:deploy -- --target dev` → `npm run db:migrate:status -- --target dev`. Target: `hospitality_core_dev` only. Recovery: restore the snapshot into a **new** development cluster as in `backend/scripts/db-safety/README.md`; never over the existing volume.

---

## 9. Risks and remaining blockers

| ID | Item | State |
|---|---|---|
| B1 | Code delivery: the server can only deploy what it can fetch; the release branch is local | Needs S1 |
| B2 | Domain / tunnel / Access policy | Needs S2 |
| B3 | Staging container (≥ 4 GB recommended) and an administrator | Needs S3 |
| B4 | Staging secrets generated on the server by a named operator | Needs S4 |
| B5 | Prisma's runner has never run these migrations here (db-guard blocked it); first run must be on an empty database after a backup | Accepted risk, mitigated by §7.6 |
| B6 | Production's real migration level and data were never queried; a rehearsal on a restored real production backup is required before any production migration | Not needed for staging |
| R1 | Live-mode `RAZZO_PAY_WEBHOOK_SECRET` may be blank in production, making webhook signatures forgeable (§2.3) | Decision needed (not a staging blocker) |
| R2 | Synchronous import confirm: ~32 s for 500 rows on a fast machine; proxy read timeout set to 120 s in §7.8; keep pilot files ≤ ~100 rows | Documented |
| R3 | CI runs no tests; the new tests are not yet in any pipeline | Recommended follow-up |
| R4 | No central logging/alerting; uptime check and daily log review are manual | Documented |
| R5 | A browser used for both production and staging shows two logins; with a separate domain they never interact | Documented |
| R6 | A Room Type cannot be deleted | Follow-up |

---

## 10. The smallest set of approvals required to launch private staging

| # | Approval | Needed for |
|---|---|---|
| **S1** | Push **only** `release/accommodation-pilot-staging` to the GitHub remote, and a **read-only deploy key** for the server | The server getting the code |
| **S2** | Staging **domain** (recommended: separate registrable domain), a **new** Cloudflare tunnel, and an **Access allow-list** of named e-mail addresses | HTTPS, privacy, isolation |
| **S3** | Provision the staging container (**4 GB / 2 vCPU / 30 GB** recommended; paid hosting if applicable) and name its administrator | The environment itself |
| **S4** | A named operator generates all staging secrets **on the server** (no production secret reused) | Secrets |

Everything else — the development-database migration (§8), the live-mode webhook secret (R1), CI tests (R3), and sending the client workbook — is **not** required to launch private staging and can be decided separately.

---

## 11. Not done, by instruction
No push, deployment, DNS/Cloudflare change, paid hosting, shared or production database change, live credential generated or installed, client file sent, or client data uploaded. No permission or database safety guard was bypassed: where the guard blocked an action (direct `prisma migrate deploy`, `DROP DATABASE`, Docker volume deletion) I used a permitted alternative or stopped and reported it.
