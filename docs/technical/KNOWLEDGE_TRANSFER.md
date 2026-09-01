# Knowledge Transfer Documentation

This is the "start here" index for the whole documentation suite — an onboarding path for anyone picking this project up cold: a new engineer, a new hire, or a future AI assistant session with no memory of how this codebase was built.

## 1. What this project is

Razzo Stay (internally, "Hospitality Core") is a multi-tenant hospitality management platform for hospitality businesses in Kenya, organized as Organization → Branch → Business Unit, so one hotel's front desk, restaurant, bar, spa, gym, and more can all run on one platform with database-enforced tenant and branch isolation, rather than as disconnected paper/POS/WhatsApp systems. For the full picture — architecture, tech stack, current status, and history — read [`docs/PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md) in full; this index does not repeat it.

## 2. Recommended reading order

The full, final index of every document in this suite — mapped explicitly against the 17 documentation categories requested for this project — lives in [`docs/technical/README.md`](README.md). Read that first if you want the complete map; what follows here is the same set, ordered as an onboarding path.

**Start here — the big picture:**

1. [`README.md`](../../README.md) — repo layout, local dev setup, build/deploy commands, safety rules.
2. [`docs/PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md) — the authoritative architecture and status reference: tenant/branch isolation, the reservation ledger and no-double-booking guarantee, the event bus, the Business Unit installation model, permissions, full tech stack, current repo status, migration history, and known gaps.
3. [`docs/technical/ARCHITECTURE.md`](ARCHITECTURE.md) — the visual companion: system/component, request-flow, entity-relationship, and deployment-topology diagrams.
4. [`docs/technical/DECISION_RECORDS.md`](DECISION_RECORDS.md) — why the project is built the way it is, as dated ADRs.

**What it does:**

5. [`docs/USER_GUIDE.md`](../USER_GUIDE.md) — task-oriented walkthrough of every real screen and workflow, for guests, front desk/housekeeping staff, Business Unit staff, and Owners/GMs.

**How it's built and run:**

6. [`docs/technical/SOFTWARE_DEVELOPMENT.md`](SOFTWARE_DEVELOPMENT.md) — module structure, coding conventions, testing status, contribution workflow.
7. [`docs/technical/API_REFERENCE.md`](API_REFERENCE.md) — the full internal API surface, module by module.
8. [`docs/technical/DATA_DOCUMENTATION.md`](DATA_DOCUMENTATION.md) — the data model by domain, PII inventory, retention status.
9. [`docs/technical/INFRASTRUCTURE.md`](INFRASTRUCTURE.md) — full production topology and what happens if each piece fails.
10. [`docs/technical/DEPLOYMENT.md`](DEPLOYMENT.md) — CI, the real (manual) deploy process, migrations, rollback.
11. [`docs/technical/RUNBOOKS.md`](RUNBOOKS.md) — step-by-step procedures for real operational scenarios.
12. [`docs/technical/KNOWN_ISSUES.md`](KNOWN_ISSUES.md) — historical incidents and their fixes, plus currently open gaps.
13. `docs/Server_Documentation.md` — the full, blow-by-blow production migration narrative, and the ground rule that nothing destructive happens to the production server or database without being explained first.

**Business context:**

14. [`docs/technical/VENDOR_REGISTER.md`](VENDOR_REGISTER.md) — every third-party service this system depends on, its integration status, and what breaks if it goes down.
15. [`docs/technical/ROADMAP_TECH_DEBT.md`](ROADMAP_TECH_DEBT.md) — code-derived technical debt inventory, plus an honest statement on the (non-existent) formal product roadmap and a template for the business to fill in.

**Security, access, and legal/organizational — read last, since they depend on everything above being understood first:**

16. [`docs/technical/ACCESS_CREDENTIALS.md`](ACCESS_CREDENTIALS.md) — what accounts/systems exist and how access is granted.
17. [`docs/technical/SECURITY.md`](SECURITY.md) — the real security posture, and what's explicitly not yet in place.
18. [`docs/technical/BACKUP_DR_BC.md`](BACKUP_DR_BC.md) — real backup practice today, and the disaster-recovery/business-continuity gaps that need a business decision.
19. [`docs/technical/OWNERSHIP_IP.md`](OWNERSHIP_IP.md) — what this repository can and cannot say about IP ownership, licensing, and trademark status.

## 3. First week — practical checklist

- **Get local dev running.** Follow [`README.md`](../../README.md)'s "Local development" section (backend: `cd backend && npm install && cp .env.example .env` then fill in real values, `npx prisma migrate deploy`, `npm run dev`; frontend: `cd web && bun install && cp .env.example .env && bun run dev`).
- **Read the safety rules before touching anything real.** [`README.md`](../../README.md)'s "Safety rules for anyone changing this codebase" section (never run `prisma migrate reset` or a blind `prisma db push` against the real database; never drop/truncate production tables directly; back up before anything structurally risky) applies to the production database and server, not just as suggestions. `docs/Server_Documentation.md`'s own ground rule states this even more plainly: **nothing destructive happens to the production server or its database without being explained first — what it changes, why, what could go wrong, and how to undo it — and without explicit go-ahead.**
- **Understand you do not have production credentials by default.** No production database password, SSH key, Cloudflare dashboard login, or third-party vendor account credential should be assumed available just because this documentation describes what those systems do. Who to actually ask for production access: `[TO BE DEFINED BY THE BUSINESS]`.
- **Know where the money/guest-data risk actually lives.** Read `docs/PROJECT_DOCUMENTATION.md` Section 2 (tenant isolation, branch isolation, the no-double-booking guarantee) before making any change near reservations, payments, or multi-tenant data access — these are the guarantees the whole architecture is built around protecting.

## 4. Key people and roles

This repository has no formal record of real names, titles, or roles beyond what is directly observable in its own history and hosting metadata. Rather than invent titles, here is exactly what was found:

- **GitHub organization hosting the code:** `Razzo-Africa-Ltd` (confirmed via `git remote -v`; see [`docs/technical/OWNERSHIP_IP.md`](OWNERSHIP_IP.md)).
- **Commit authorship on record** (`git log --format='%an <%ae>' | sort -u`), verbatim:
  - `Lovable <noreply@lovable.dev>` — an automated identity associated with the Lovable.dev AI app-builder platform the frontend's original design was generated from, not a person.
  - `gpt-engineer-app[bot] <159125892+gpt-engineer-app[bot]@users.noreply.github.com>` — an automated bot identity, not a person.
  - `unknown <fred2010525@gmail.com>` — the only human-attributed author identity on record in this repository's git history. The literal recorded name is the string `unknown`; no title, role, or employment relationship is stated anywhere in the repository for this person, and none is invented here.
- **Who owns which vendor account, who owns the codebase's legal IP, who has production access, and who a new engineer should actually contact for onboarding, credentials, or business decisions** — all `[TO BE DEFINED BY THE BUSINESS]`. See [`docs/technical/VENDOR_REGISTER.md`](VENDOR_REGISTER.md) and [`docs/technical/OWNERSHIP_IP.md`](OWNERSHIP_IP.md) for the specific placeholders.

## 5. What accounts and systems you'll need access to

For the full list of every third-party vendor/service this system depends on, its integration status, and where account ownership is still an open business question, see [`docs/technical/VENDOR_REGISTER.md`](VENDOR_REGISTER.md).

For what internal accounts/systems exist (production server, database, deploy access, and how access is actually granted) see [`docs/technical/ACCESS_CREDENTIALS.md`](ACCESS_CREDENTIALS.md).

Neither document hands you working credentials — both exist to tell you *what* you'll eventually need access to and *who* (once defined) can grant it, per the first-week checklist above.
