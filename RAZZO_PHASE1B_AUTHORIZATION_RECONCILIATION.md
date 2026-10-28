# Razzo Phase 1(b) — Authorization Reconciliation

Branch `feature/phase1b-granular-authz`, worktree `phase1b-worktree`, created from the accepted WP-8C commit `70fc9fa` (which already contains the Accommodation simplification commits through `22cdda3`; verified with `git merge-base --is-ancestor`). Nothing pushed, merged, migrated or deployed.

## 1. WP-8C report vs. the code (what was true)

| WP-8C statement | Verified finding |
|---|---|
| "Housekeeping transition routes attach no branch context" | **Partly misleading.** In production the router is wrapped by `gateRouter("accommodation", …)`, which runs `requireAuth → attachPropertyContext → requireBusinessUnit` for every route, and every service call passes the context branch to `assertPropertyContextMatch`. So production was branch-isolated, but only *because of the wrapper*: the router file itself did not establish a branch and was unsafe if mounted bare. Fixed: every route now attaches the branch itself (tested bare). |
| "Legacy kitchen routes attach no branch context" | **Mostly wrong, with two real holes.** 28 of 30 kitchen routes already ran `attachPropertyContext`, and their services assert the record's branch. The two exceptions — `POST /menu-items/option-groups` and `POST /menu-items/options` — had **no branch context and no property check at all**: any login with `kitchen_menu` could attach options to *another branch's* menu items. Fixed and tested. |
| (SEC-05, open since the audits) | **Confirmed still open:** five kitchen READ routes (`/kitchen-orders`, `/kitchen-orders/:id/balance`, `/kitchen-stations`, `/kitchen-stations/:id/queue`, `/menu-items`) had no permission check — any authenticated login with a branch (housekeeping, laundry, security…) could read order lists with guest names, rooms and balances. Fixed. |
| DEC-13 (kitchen router not gated by Restaurant) | **Confirmed.** The kitchen POS is mounted at platform level. Adopted the register's recommendation **(a)**: gated by the Restaurant installation/entitlement at the request's branch. Rationale: menu items, the order engine and its stations are created only through the Restaurant unit, so a tenant without Restaurant has no usable kitchen; the frontend route registry now agrees. **Needs owner confirmation** only for the hypothetical tenant that "runs a kitchen without Restaurant" (none known; the pilot tenant is Accommodation-only). |

## 2. The six questions for every legacy route family

| Question | Kitchen (before → after) | Housekeeping (before → after) | Bar / Coffee orders |
|---|---|---|---|
| Organization identified | RLS via `withTenant` ✅ | ✅ | ✅ |
| Authorized property resolved | 28/30 routes ✅; 2 option routes ❌ → ✅ | ✅ only via the wrapper → ✅ in the file itself | ✅ (gated routers) |
| Record belongs to that property | services assert ✅; option creation ❌ → ✅ | services assert ✅ | services assert ✅ |
| Business-unit entitlement | ❌ → ✅ (Restaurant gate) | ✅ (Accommodation wrapper) | ✅ |
| Effective scoped assignments used | ✅ (WP-8C resolver) | ✅ | ✅ |
| Own-work vs supervisor distinguished | ❌ → ✅ (own order, own station) | ❌ → ✅ (own room, no self-inspection) | partly (take/settle split; own-order rule not applied — see limitations) |

## 3. Branch-context compatibility rules (explicit)
- `x-property-id` is **never trusted by itself**: `attachPropertyContext` validates it against the login's authority (primary branch + active assignments; Owner/AI: any branch of the tenant) and RLS.
- **Single-branch logins** (every pre-WP-8C login) without a header: pinned to their branch, exactly as before. Legacy and server-generated clients keep working.
- **Multi-branch logins** (primary + assignments; only exist since WP-8C): reads without a header default to the primary branch; **writes without a header are refused** (`400 BRANCH_REQUIRED`) because the target branch would be ambiguous. The web app always sends the header; the mobile contract (`/my-access` + `x-property-id`) does too.
- Unrestricted logins (Owner): no header = tenant-wide as before; a header binds the request to that branch, and a record of another branch is a `404`.
- A header naming a branch the login cannot operate in → `403`; a foreign tenant's branch → `404`.

## 4. What was decided from the approved design (no new roadmap)
Key names follow `HOSPITALITY_CORE_ROLE_AND_WORKSPACE_MATRIX.md` §5 where it names them (`restaurant.orders.take`, `kitchen.orders.progress`, `bar.orders.settle`, `coffeeShop.orders.settle`, `maintenance.tasks.work`, `housekeeping.rooms.inspect`); `restaurant.orders.settle` and the `*.orders.take` family are the same naming pattern the Matrix uses for the settle split (its own words: "split `kitchen_manage` into progress / settle / adjust"). `adjust` already exists as `restaurant.pos.void|discount|refund` and `bar.pos.*`/`coffeeShop.pos.*`, so **no duplicate key was invented**. `housekeeping.rooms.work` is the one name not in the Matrix: it is the own-rooms key the Matrix describes as "`housekeeping` (own)".

## 5. Phase 2 decisions recorded (not implemented)
- **DEC-03 cashier sessions:** one shared cashier-session service; each session attributable to employee + property + a specific outlet/collection point; Restaurant and Bar sessions stay distinguishable; no per-unit engines.
- **D-A05 approval thresholds:** configurable approval policies in Phase 2; no monetary limit is invented. Existing high-risk operations keep their current permission requirements (void, discount, refund, settle are now *separate, explicit keys* — the approval engine will gate these). An absent policy never becomes a bypass.
- **D-P04:** role-template application is explicit and opt-in (already true: the apply endpoint is Owner-only, creates an inert role, never touches existing grants). No conflict with approved documents; the one wording conflict — the Matrix calls the templates "seeded suggestions" with an "apply recommended templates" action — is consistent with opt-in.
