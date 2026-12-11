# 2026-12-11 — Audience engine: one source, auto-synced to Cloud Functions

## What landed (uncommitted)
| File | What |
|---|---|
| `src/app/Participant Intelligence/audience-engine/{index,version,db-port}.ts` | Start of the shared participant-filter engine: `ENGINE_VERSION` and the `AudienceDb` port. The filter rules themselves are NOT moved yet |
| `scripts/pack-audience-engine.mjs` | esbuild → `index.cjs` + `.d.ts` → `npm pack` → `functions/vendor/starlabs-audience-engine-<ver>-<sha>.tgz` → `npm install --package-lock-only` points functions at `@starlabs/audience-engine` |
| `.github/workflows/sync-audience-engine.yml` | On a push to `development` that touches the engine: pack into a checkout of starlabs-cloud-function `development`, then commit and push. That push fires the functions repo's own `deploy-functions.yml` (→ starlabs-test) |

## Why
- **Operator:** the scheduled-messages feature resolves a saved PI filter inside a Cloud Function. The filter code must not be duplicated, and a merge to Angular `development` must reach functions with no manual step.
- **Source stays in starlabs-angular:** PI is where filters are designed. Under `src/app/Participant Intelligence/**`, the `profiles` suite glob already covers it, so the readiness gate does not see uncovered files.
- **Vendored .tgz rather than a git or registry dependency:** `firebase deploy` uploads `functions/` and Cloud Build runs `npm install` there without GitHub credentials. A file inside the uploaded folder always installs, and the functions repo keeps a committed record of which engine version is deployed.
- **The workflow calls the script directly (no npm script):** `package.json` is crossCutting in the hub's suites-manifest, so touching it would make every suite mandatory. `scripts/**` and `.github/**` are neutral.
- **Reuse deploy-functions.yml (no second deploy path):** a push made with a PAT starts workflows in the target repo; one made with the default `GITHUB_TOKEN` would not. Hence the secret `FUNCTIONS_REPO_TOKEN`.
- **Purity guard:** the pack fails if the bundle pulls in anything outside the engine folder (verified: an `@angular/core` import is rejected). This is what keeps the code runnable in both places.

## Verified
- Pack against a scratch copy of the functions `package.json` and lock: tgz produced, dependency and lock entry written, `require('@starlabs/audience-engine')` → `ENGINE_VERSION 0.1.0`.
- Guard rejects an Angular import.
- Workflow YAML parses.
- NOT run on GitHub yet: needs the secret and a push to `development`.

## Pending
- Operator: create the `FUNCTIONS_REPO_TOKEN` secret (fine-grained, Contents read & write on starlabs-cloud-function only).
- Functions `development` is not branch-protected today (checked). If it becomes protected, switch the push to a PR.
- Every engine change redeploys ALL functions to starlabs-test (the existing push trigger). A targeted deploy (`[skip ci]` + `workflow_dispatch only=`) is an option once the engine has known consumers.
- Next: move the PI filter rules into the engine. Plan: `~/.claude/plans/2026-12-08-scheduled-audience-comms.md`.

---

# Same day, part 2 — the engine itself: filter in → profile ids out (feature/pi-event-queue-filters)

## What changed (uncommitted)
| File | What |
|---|---|
| `audience-engine/model.ts`, `rules.ts`, `util.ts` | **Moved unchanged** from `participant-intelligence.component.ts`: models (L46–436), the filter engine (L535–1293), and value helpers (L1698–1728). Top-level helpers are now `export`ed; `dayKey` moved into util.ts to break an import cycle |
| `audience-engine/mapping.ts` | **Moved** from ParticipantDataService (private methods → exported functions): `mapParticipant` (+ normFinancial, collapseSupport, mapRemarks, mapEmi) and `mapSavedFilter` (+ countCondition, productRules, productSubscriptionFilter, subscriptionFilter, legacySubscriptionEnd, range) |
| `audience-engine/loader.ts` | The service's reads (`loadReference`, `loadParticipants`, `loadQueueTokens`, `loadProductSubscriptions`, `loadEventDetails`), ported to `AudienceDb`. Same collections, clauses, fallbacks and mapping |
| `audience-engine/context.ts` | `assembleContext` / `buildFilterContext` (the store's filterContext), `withLastEvents`, `normalizeFilter` (the store's normalizeSaved), `requiredLoads`, `notApplied` |
| `audience-engine/resolve.ts` | **New public API**: `resolveProfileIds(db, input)` → `string[]`; `resolveAudience` → ids + count, signature, engineVersion, notApplied. The input is a partial FilterModel, `{ savedFilter: doc }` or `{ savedFilterId }`. Unknown keys and wrong kinds throw `AudienceError` |
| `audience-engine/admin-db.ts`, `../audience-web-db.ts` | Adapters: `adminDb(admin.firestore())` (inside the engine; no import needed) and `webDb(firestore)` (Angular side, imports @angular/fire) |
| `participant-intelligence.component.ts` | Imports from the engine and `export *` re-exports it. The service's reads delegate to the loader through `webDb`. The store's filterContext / queueSets / lastEventByPid / segmentSets / normalizeSaved / init call the engine. 9,972 → ~8,500 lines |
| `participant-intelligence.unit.spec.ts` | `mapper` now calls the engine functions (it used to reach into the service's private methods). No assertion changed |
| `audience-engine/audience-engine.unit.spec.ts` | 15 new cases for partial / saved / id input, self-loading, `notApplied`, errors |
| `scripts/pack-audience-engine.mjs`, sync workflow | Allow-list `participants-analytics.engine.ts` (UP/CPM product ids), but only while it imports nothing. Types are emitted to `types/` |

## Why these shapes
- **The caller gives only a filter and a db.** That is the operator's requirement (2026-12-11): "it should accept the filters, process itself and give the profile ids", "sometimes without saved filters". The engine decides what to load (`requiredLoads`). Attended needs no event reads; Requested / Confirmed / Details load event data; queues load tokens.
- **Partial filters are strict about keys.** A typo like `custmerstatus` silently widening a message's audience is the worst failure for a send, so unknown keys and a list given as a single value throw.
- **`notApplied` and the `resolveProfileIds` refusal.** The screen shows an unapplied part as "fetch to apply" and leaves it out. A send has nobody to show it to, so it must fail instead of going to a wider list.
- **`ref()` on the port.** Reference-field queries (`eventref in`, `productref ==`) need SDK-specific references, and the engine never builds Firestore values itself.
- **Port `where(..., orderBy)`.** `orderBy('name')` also drops docs without a name, and the server must list exactly the people the screen lists.
- **PI keeps its signals.** The store still memoises each piece separately for instant refine, but assembles them with the engine's `assembleContext`, the same function `resolveAudience` uses.

## Verified
- `tsc -p tsconfig.app.json`: 0 errors. `ng build --configuration production`: OK (only the existing CSS warnings in other screens).
- PI + engine unit specs: **166/166** (151 existing, unchanged assertions, + 15 new).
- Packed tgz (28 KB) in plain Node 22 through `adminDb`: partial, saved-id and confirmed-event filters resolve; a typo throws `AudienceError unknown-field`.
- **Real firebase-admin 13.10 on the Firestore emulator** (`demo-audience-engine`, port 8085, Java 21): 8/8, including `eventref in` with admin refs, orderBy dropping a nameless doc, live queue + stage, and a saved filter by id.
- NOT checked in the browser: the screen is auth-gated, and no one is serving this worktree. The screen code path is covered by the type-check and the unchanged spec.

## Revert guide (PI screen)
To undo the engine move on this branch: restore `participant-intelligence.component.ts` and `participant-intelligence.unit.spec.ts` from the branch head, and delete `src/app/Participant Intelligence/audience-engine/` and `src/app/Participant Intelligence/audience-web-db.ts`. Nothing else imports them yet.

## Pending
- Secret `FUNCTIONS_REPO_TOKEN`. Commit on this branch (operator approval).
- The `charan-release` working tree still holds the OLDER, skeleton-only copies of the four sync files (left there on operator's instruction): they don't include this work.
- Next feature steps: "Use for communication" flag, planner Audience type, `communicationplannerdispatch`.

## Part 3 — contacts in one read (engine 0.2.0)
- `resolveAudience` now also returns `people` (the matching Participant rows). The new `resolveContacts(db, input)` returns `{ profileid, name, email, phone, countrycode }[]` from the same single `participant metadata` read. It refuses unapplied parts, like `resolveProfileIds`.
- **Why:** the operator's other system wanted contacts. The first snippet re-read `participant metadata` (`loadParticipants`), which is a second full scan.
- Delivery hold stays with the caller (`profile_data` / `new_user_data`, `deliveryonhold`): it is a sending rule, not a filter rule.
- Verified: unit 170/170 (4 new). Emulator: same 3 contacts as before, and a counter on `firestore.collection` shows 1 `participant metadata` read.
- Download copies (not in git): `dist/audience-engine-package/` in the charan-release checkout.

## Part 4 — one call: getContacts (engine 0.3.0)
- Operator: "I just need profileid, name, email, number, countrycode in a single function". `resolveContacts` is replaced by `getContacts(firestore, savedFilterId)` → `{ profileid, name, email, number, countrycode }[]`. It takes `admin.firestore()` directly (wrapped in adminDb inside) or any AudienceDb. Delivery hold is applied inside (`loadDeliveryHeld`: profile_data / new_user_data `deliveryonhold == true`, the same rule as commonService.getDeliveryHeldProfileIds). One participant metadata read.
- **Why delivery hold moved inside:** the caller asked for one function. Leaving the hold to every caller is how someone on hold gets messaged.
- Verified: unit 170/170. Emulator: the held profile and the non-active profile are left out; a missing id gives "Saved filter missing not found".
