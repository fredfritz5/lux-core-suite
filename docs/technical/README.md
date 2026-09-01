# Technical Documentation — Index

This folder, together with the three documents one level up in `docs/`, is the full formal technical documentation suite for this project, covering the 17 categories requested. Every document was written by directly reading this repository's actual code, configuration, and history — not guessed from naming conventions. Where a category genuinely requires real business, legal, or organizational facts this repository cannot supply (who owns which vendor account, what the legal entity structure is, what RTO/RPO targets the business wants), the document says so plainly and marks it `NEEDS INPUT` or `[TO BE DEFINED]` rather than inventing an answer. See [§3](#3-what-needs-your-input) below for a consolidated list of every one of those.

## 1. The 17 categories, mapped to what actually covers them

| # | Category (as requested) | Document(s) |
|---|---|---|
| 1 | Software development documentation | [`SOFTWARE_DEVELOPMENT.md`](SOFTWARE_DEVELOPMENT.md) |
| 2 | System architecture | [`../PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md) §2 (prose, in depth) + [`ARCHITECTURE.md`](ARCHITECTURE.md) (diagrams) |
| 3 | API and Integration documentation | [`API_REFERENCE.md`](API_REFERENCE.md) (internal API surface) — third-party integrations covered in [`../PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md) §3 and [`VENDOR_REGISTER.md`](VENDOR_REGISTER.md) |
| 4 | Infrastructure and systems documentation | [`INFRASTRUCTURE.md`](INFRASTRUCTURE.md) |
| 5 | Deployment and DevOps documentation | [`DEPLOYMENT.md`](DEPLOYMENT.md) |
| 6 | Access and Credential management | [`ACCESS_CREDENTIALS.md`](ACCESS_CREDENTIALS.md) |
| 7 | Cybersecurity documentation | [`SECURITY.md`](SECURITY.md) |
| 8 | Backup, Disaster Recovery and Business Continuity | [`BACKUP_DR_BC.md`](BACKUP_DR_BC.md) |
| 9 | Operations/Runbooks | [`RUNBOOKS.md`](RUNBOOKS.md) |
| 10 | Data Documentation | [`DATA_DOCUMENTATION.md`](DATA_DOCUMENTATION.md) |
| 11 | Third Party/Vendor Register | [`VENDOR_REGISTER.md`](VENDOR_REGISTER.md) |
| 12 | User and Administrator Manuals | [`../USER_GUIDE.md`](../USER_GUIDE.md) (user manual — every guest/staff/owner workflow) + [`RUNBOOKS.md`](RUNBOOKS.md) §"System Administration" (server/technical administration, distinct from business-level use) |
| 13 | Troubleshooting and known issues register | [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md) |
| 14 | Product roadmap and technical debt | [`ROADMAP_TECH_DEBT.md`](ROADMAP_TECH_DEBT.md) |
| 15 | Decision Records | [`DECISION_RECORDS.md`](DECISION_RECORDS.md) |
| 16 | Ownership and intellectual property records | [`OWNERSHIP_IP.md`](OWNERSHIP_IP.md) |
| 17 | Knowledge Transfer Documentation | [`KNOWLEDGE_TRANSFER.md`](KNOWLEDGE_TRANSFER.md) |

Plus three documents that predate and anchor this suite, one level up in `docs/`:

- [`../PROJECT_DOCUMENTATION.md`](../PROJECT_DOCUMENTATION.md) — what the platform is, its architecture in depth, current status, and history.
- [`../USER_GUIDE.md`](../USER_GUIDE.md) — the full user/administrator manual (category 12).
- [`../Server_Documentation.md`](../Server_Documentation.md) — the original, blow-by-blow production migration log and command reference; several documents above summarize and link to it rather than repeat it.

For a guided reading order rather than this reference table, see [`KNOWLEDGE_TRANSFER.md`](KNOWLEDGE_TRANSFER.md) §2.

## 2. How this suite was built, and what that means for trusting it

Every document was produced by directly reading this repository's source code, configuration files, migration history, and the two prior documentation files (`PROJECT_DOCUMENTATION.md`, `Server_Documentation.md`) — not by inference from file names or assumption. Each was instructed under one non-negotiable rule: **never fabricate a fact to fill a gap.** Where something is genuinely unknown, unverifiable, or is a business/legal decision rather than a technical fact, the document says so plainly rather than inventing a plausible-sounding answer. A few real corrections surfaced during review before this suite was finalized — for example, `PROJECT_DOCUMENTATION.md` originally stated that permission/role/Business-Unit caches were backed by Redis; direct code inspection during this effort showed they're actually in-process JS `Map` caches, and that document has been corrected accordingly (see `INFRASTRUCTURE.md` §2.6 for the detail). That correction is itself evidence of how this suite was built: checked against real code, not assumed.

That said, these documents were written in one focused session. Treat them as a strong, accurate starting reference — verified against the code as it stood on 2026-09-01 — not as something that never needs re-checking as the code continues to change.

## 3. What needs your input

Every placeholder below was deliberately left as a placeholder rather than guessed. This is the complete, consolidated list — organized by document, not by every individual table row — so you can work through it once rather than hunting across 16 files.

### Business & organizational facts (the largest bucket)

- **[`ACCESS_CREDENTIALS.md`](ACCESS_CREDENTIALS.md) Part B** — a 16-row register (database roles, Redis, JWT secret, every payment/email/AI/media provider, server SSH, Cloudflare dashboard, both GitHub repos) needs: who currently has access, rotation schedule, date last rotated, and an owner/responsible person, for each row.
- **[`VENDOR_REGISTER.md`](VENDOR_REGISTER.md)** — for every vendor listed (M-Pesa/Safaricom, Anthropic, Gemini, Groq, Brevo, Gmail, Resend, Cloudinary, both GitHub repos, the Proxmox host, Cloudflare): account owner and contract/billing details. The Proxmox host row specifically needs *which company hosts the server* — that fact isn't recoverable from this repository at all.
- **[`OWNERSHIP_IP.md`](OWNERSHIP_IP.md)** — six open items needing the business and its legal counsel: the legal entity that owns the IP (and whether `Razzo-Africa-Ltd` is that entity), contractor/employee IP-assignment agreements, trademark status of "Razzo Stay"/"Hospitality Core", a formal license choice for the codebase (there is currently no `LICENSE` file at all), and confirmation of the terms under which the original Lovable.dev-generated frontend output may be used commercially.
- **[`ROADMAP_TECH_DEBT.md`](ROADMAP_TECH_DEBT.md)** — no formal, business-approved product roadmap exists; a Now/Next/Later (or quarterly) template is provided empty, ready for the business to fill in. The technical-debt half of this document is real and code-derived, not a placeholder.
- **[`KNOWLEDGE_TRANSFER.md`](KNOWLEDGE_TRANSFER.md)** — who a new engineer should actually contact for production access, onboarding, or business decisions. This repository's git history has exactly one human-attributed commit author, recorded literally as `unknown <fred2010525@gmail.com>` — worth deciding whether that should be corrected to a real name going forward.

### Security & continuity facts (technical, but requiring a real decision, not just documentation)

- **[`SECURITY.md`](SECURITY.md) Part B** — five things confirmed genuinely not in place, each a real decision for the business to make (not just a documentation gap): automated dependency-vulnerability scanning (no Dependabot, no `npm audit` in CI), a formal penetration test, a written incident-response plan, a security/vulnerability-disclosure policy, and security-headers middleware (no `helmet` or equivalent). None of these were invented as if they existed.
- **[`BACKUP_DR_BC.md`](BACKUP_DR_BC.md) Part B** — RTO and RPO targets, an off-site backup strategy (backups currently live only on the same server they protect against — a real, named gap), a documented failover procedure, and an outage communication plan (who gets notified, how) are all templated but empty, pending real business decisions.
- **A related, smaller item surfaced during this same review** ([`SECURITY.md`](SECURITY.md) §A.6, [`ACCESS_CREDENTIALS.md`](ACCESS_CREDENTIALS.md) §A.3): `backend/.env.example` is missing the `BREVO_*` template variables even though production actually runs on Brevo, and separately contains real-looking (not placeholder) M-Pesa sandbox values that, while confirmed to be Safaricom's own public test credentials rather than a live secret, set a bad precedent worth fixing in the template itself.

### Not a "needs input" item, but worth your direct attention

- **[`API_REFERENCE.md`](API_REFERENCE.md) — the trust-proxy / rate-limiting gap.** `express-rate-limit` is configured on the public guest-booking routes, but no `app.set("trust proxy", ...)` exists anywhere in the backend. Behind the Cloudflare Tunnel + Nginx chain this project actually runs behind, that likely means the rate limiter is keying every visitor into one shared bucket instead of limiting per real client IP — a real, fixable configuration gap, not a missing business decision.
- **[`RUNBOOKS.md`](RUNBOOKS.md) — the `pg_restore` step has never actually been run.** The documented restore command is the standard, correct counterpart to the `pg_dump` backup command that *has* been run and confirmed in production — but the restore side of that pair has not itself been tested against a real backup file this session. Worth rehearsing against a disposable database before ever relying on it during a real incident.
