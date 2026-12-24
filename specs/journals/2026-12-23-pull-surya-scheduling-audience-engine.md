# 2026-12-23 — Scheduled communication on the shared audience engine (Surya's planner + PI flag, our engine)

Source: `origin/surya-development` at `8f544f71` (22 Dec) for the planner and the PI flag; `feature/pi-event-queue-filters`
at `39a10b3f` (11 Dec) for the engine. Functions side reviewed, not changed: `starlabs-cloud-function`
`origin/surya-development` `d03fe2e` (`communicationPlannerSchedule`).

## Why
Operator: the Participant Intelligence filters are already a package (`@starlabs/audience-engine`, built in the
"Message scheduling with participant filters" session), and Surya's Cloud Function already calls its `getContacts`.
But the engine's source was only on the feature branch, so PI on charan-release still carried its own copy of the
rules. Two copies drift on the next filter change, and the CF would message a different list from the one PI shows.
Now: one source, PI and the planner import it, and a merge to `development` repacks it into the functions repo.

## What changed (uncommitted)
| File | Change | Why |
|---|---|---|
| `src/app/Participant Intelligence/audience-engine/**`, `audience-web-db.ts` | Taken whole from `39a10b3f` | Our PI copy equalled `8c8315dc`, the version the engine was carved from, so nothing of ours is lost |
| `participant-intelligence.component.ts` | `39a10b3f` (engine imports) + Surya's "For Communication" (`56226244`, `2b32ae27`) by 3-way merge | One overlap: Surya added `communication` to `Audience`, which now lives in `audience-engine/model.ts` — added there |
| `participant-intelligence.unit.spec.ts` | Taken from `39a10b3f` | Calls the engine functions; no assertion changed |
| PI dialog checkbox | `data-testid="pi-dlg-communication"` added | So a spec can drive it |
| `communication-grid-planner.component.{ts,html,css}` | Taken whole from Surya (our copy equalled his base) | Template variables, cc/bcc, attachments, WATI presets/params, schedule with a saved filter |
| planner html | 48 `data-testid` hooks added (`cgp-…`); the saved-filter select renamed `cgp-form-eventref` → `cgp-form-savedfilter` | The gate blocks unhooked controls; the event select already owned `cgp-form-eventref` |
| planner ts/html/css | **"Count people now"** under the saved-filter picker: `getContacts(webDb(firestore), id)` | Same call as the CF, so the count is the list a send would go to right now (delivery hold included). On demand only: it reads all of participant metadata |
| planner ts `fetchSavedFilters` | Leaves out soft-deleted filters (`isdeleted`) | PI hides them; a deleted filter must not be a send target |
| `scripts/pack-audience-engine.mjs` | Packs into `functions/packages/` (was `vendor/`) | Operator: the folder Surya's CF installs from |
| `.github/workflows/sync-audience-engine.yml` | `packages/`; `git add -A -f`; also runs on `charan-release` as a **dry run** (prints the diff, pushes nothing) | The functions repo's root `.gitignore` has `*.tgz`: without `-f` the package is silently left out and the deploy's `npm install` fails. Dry run = test the sync before `development` |

## Found
- **Surya's `.tgz` was never committed** (`*.tgz` in the functions root `.gitignore`). His `package.json` points at
  `file:packages/starlabs-audience-engine-0.3.0-8c8315dc.tgz`, so a deploy from git would fail; it works only from his machine.
- The App-notification template picker (`cgp-form-apptemplate`) is gone from Surya's create form (Email + WhatsApp only).
- Surya's CF window: `scheduledAt` within ±5 min of each 5-minute run → sends up to 5 min early, never sends if a
  run is >5 min late, and has no claim step (two overlapping runs could both send). Functions-side; not changed here.

## Verified
- `tsc -p tsconfig.app.json` 0 errors; `ng build --configuration development` OK.
- Unit (PI + engine): 170/170.
- Pack into a scratch copy of Surya's functions `package.json`/lock: `file:packages/starlabs-audience-engine-0.3.0-<sha>.tgz`,
  `index.cjs` **identical** to the 8c8315dc package Surya deployed (only the version stamp and the `communication` type differ).
  `require()` in plain Node: `getContacts` loads and refuses a missing filter.
- Hooks: comms and profiles aligned (hub branch `test/comms-scheduling-audience-engine`: CGP-ADDR3, PI-ADDR5).
- Readiness gate like CI (temp merge with `origin/development`): MATCHED; all suites, because `src/index.html`
  (the VideoAsk font move, also uncommitted) is cross-cutting.

## starlabs-test run (2026-12-23)
| Step | Result |
|---|---|
| PI: tag "Scheduling test Charan" on one profile → saved filter `aud-1798003694407`, `communication: true` | 1 of 294 participants |
| Planner preview | **0**: the profile had `profile_data.deliveryonhold = true` (PI's filter count does not apply delivery hold; `getContacts` does). Hold turned off for the test → **1** |
| `communicationPlannerSchedule` (deployed from this machine: CI deploys fail, no `FIREBASE_SERVICE_ACCOUNT` secret in the functions repo) | Picked the 11:15 item at **11:10** (±5 min window); status `send` |
| Email | `completed`, Postmark accepted |
| WhatsApp | **Failed**: WATI "template_name field is missing/wrong". `sendWatiBroadCast` sends `wati archive.watitemplateid` as the template name; the planner copied `watitemplateid` from the `wati templates` doc, which has none (it has `templatename`) → `null` |

**Fix (planner ts):** on template pick, `watitemplateid` = `watitemplateid || elementName || templatename` (as `wati-input`
does); on save, a null `watitemplateid` is filled from the template's `templatename`, so communications saved before the
fix are corrected when edited and saved again. Every planner WhatsApp send had this bug, scheduled or not.

**Re-test after the fix (test branch `29a62e74`, preview rebuilt):** WhatsApp-only item scheduled 12:35 → picked by the
12:30 run; saved `watitemplateid: "test_calling_"`; `wati archive` `sent`, totalSent 1, totalFailed 0. Delivery hold on the
test profile turned back on afterwards (`deliveryonhold: true`). The tag "Scheduling test Charan" and the saved filter
"Scheduling test - Charan only" stay on starlabs-test as fixtures.
Preview gotcha: after a redeploy the planner URL served a stale cached index (old `main-*.js`, "Invalid URL"); `?v=<sha>` loads the new build.

## Send timing fix (operator: run every minute, 2-hour catch-up)
Surya's `communicationPlannerSchedule` took items with `scheduledAt` within ±5 min of each run: both starlabs-test sends went
5 min early, an item was lost if a run was >5 min late, and nothing stopped two runs sending the same item. Also its
`status ==` + `scheduledAt` range query needs a composite index that production may not have.

| Rule | Why |
|---|---|
| Due = `status == 'scheduled'` and `scheduledAt <= now` (filtered in code over a one-field query) | Never early; a late run still sends; no composite index |
| Up to **2 hours** overdue is still sent; older → `missed` + `error` | Operator chose 2 hours (first said 1 day) |
| Transaction claim `scheduled → sending` before sending | Two overlapping runs cannot both send |
| Outcome `send` (`sentAt`, `resolvedcount`) or `failed` (`error`): no filter, 0 people at send time, or a thrown error | Nothing stays `scheduled` after its slot with no explanation |
| `timeoutSeconds: 300` | `getContacts` reads all participant metadata per item; a timeout would strand `sending` items |
| Runs **every minute** | Operator's choice: a send lands within about a minute of its slot. Cost: ~43k runs/month (inside the free invocation tier), one small query each |

Planner: `getCommStatus` honours the doc's `sending` / `failed` / `missed`, keeps an overdue `scheduled` item as Scheduled
for the 2-hour catch-up, adds a Failed filter, and shows `error` (`cgp-lib-failed-error`).

**Timing tests on starlabs-test (functions `25673fc`, planner `6823a064`):**
| Test | Slot | Result |
|---|---|---|
| First deploy | – | Cloud Scheduler `every 1 minutes`; two 14-Dec `scheduled` items → `missed` ("more than 2 hours past") |
| Failure path (delivery hold on) | 13:00 | `scheduled` until 13:00; claimed 13:00:04; `failed` 13:00:06 "No one matched the saved filter at send time" |
| Send path, email + WhatsApp | 13:10 | `scheduled` until 13:10; claimed 13:10:03; email `completed` 13:10:05, WhatsApp `sent` 13:10:09 (1/0); `send`, resolvedcount 1 |
Found by the test: `getCommStatus` ignored `status: 'send'`, so a sent item showed Scheduled for the 15-min grace →
fixed (`6823a064`). Planner after the fix: chips All 21 · Scheduled 0 · Sending 0 · Sent 16 · Draft 2 · Missed 2 · Failed 1.
Operator: keep delivery hold OFF on the Charan test profile (not turned back on).

## ⚠ Filter rules changed → deploy the functions by hand (operator decision, 2026-12-23)
Function deploys stay **manual** for now. The functions repo has no `FIREBASE_SERVICE_ACCOUNT`, so its
`deploy-functions.yml` has never deployed (every run fails at login; functions have always been deployed from a laptop).

What happens on a filter change:
| Step | Automatic? |
|---|---|
| Edit rules in `src/app/Participant Intelligence/audience-engine/` → PI screen and planner preview use them on release | yes (Angular release) |
| Merge to `development` → `sync-audience-engine.yml` packs the engine and pushes it to functions `development` (`functions/packages/`) | yes, once `FUNCTIONS_REPO_TOKEN` is set |
| **Deploy `communicationPlannerSchedule`** (and any other function that requires `@starlabs/audience-engine`) | **NO: do it by hand** |

```bash
git -C starlabs-cloud-function pull origin development
cd starlabs-cloud-function/functions && npm ci
firebase deploy --only functions:communicationPlannerSchedule --project starlabs-test
# when released:
firebase deploy --only functions:communicationPlannerSchedule --project fir-sample-aae4a
```
Until that deploy, the screen and the preview count use the NEW rules while scheduled sends still use the OLD ones, so the
preview and the actual send list can differ. The reminder is also in `audience-engine/index.ts` (top of file) and in the
sync workflow's run summary + warning on every sync.
To automate later: add `FIREBASE_SERVICE_ACCOUNT` (a starlabs-test-only deploy key) to starlabs-cloud-function.
**Operator, 2026-12-23: no `FUNCTIONS_REPO_TOKEN` for now: packing is manual too.** The sync workflow detects the missing token
and does nothing but post the manual steps (run summary + warning), so it never goes red. Manual pack, from the Angular
checkout that has the filter change:
```bash
node scripts/pack-audience-engine.mjs <path-to>/starlabs-cloud-function/functions
# in starlabs-cloud-function: git add -f functions/packages/*.tgz && git add functions/package.json functions/package-lock.json
# commit + push, then npm ci and the firebase deploy commands above
```
(`REPO_PAT` exists in starlabs-angular but is only used to read the e2e hub; whether it can write to the functions repo is unknown.)

## Revert guide (per screen)
| Screen | To undo |
|---|---|
| Participant Intelligence | Restore `participant-intelligence.component.ts` and `.unit.spec.ts` from `HEAD`; delete `audience-engine/` and `audience-web-db.ts` (the planner imports them: revert it too) |
| Communication grid planner | Restore its three files from `HEAD` |
| Sync | Delete `scripts/pack-audience-engine.mjs` and `.github/workflows/sync-audience-engine.yml` (nothing else uses them) |

## Pending
- Secret `FUNCTIONS_REPO_TOKEN` on starlabs-angular (operator).
- Surya's `communicationPlannerSchedule` into functions `development`, and the `.tgz` committed with it.
- Behavioural e2e for the preview and the schedule section (registered as ADDR fixmes).

## Production out-of-memory (2026-12-23, after the production deploy)

- **What happened:** `communicationPlannerSchedule` crashed with "Memory limit of 256 MiB exceeded" at 10:45 and 11:05 UTC. Those were the only two runs that had a due item ("Test", "Test 2"; saved filter `aud-1798022386666`). Each run claimed its item (`sending`), then died inside `getContacts`, so no email archive was written and both items stayed in `sending`.
- **Why:** `getContacts` loads all of `participant metadata` (~3.5k docs), `queue_token` (~8.6k, because the filter sets a queue status) and the reference collections, then filters in memory. starlabs-test data is small enough for 256 MiB; production data is not. Idle runs (nothing due) never touch the engine, so they stayed green.
- **Fix:** `memory: "1GiB"` on the `onSchedule` options (functions branch `fix/planner-schedule-memory`). No manifest change. Cost is negligible: idle runs are about 0.2 s.
- **Lesson:** a function that calls the audience engine must be sized for production data, not the test project's. Any new engine caller needs `memory: "1GiB"` or more.
- **Open:** the two stuck `sending` items. Also: nothing recovers an item whose run crashed after the claim.
- **Revert:** drop `memory: "1GiB"` from the options and redeploy (not recommended).
- **Shipped (same day):** functions PR #9 merged (`362a17c`), deployed to starlabs-test and production (both 1024Mi). The two stuck items were set back to `scheduled` at 11:24 UTC, inside their 2-hour window, and both sent at 11:25 (1 person each) with no errors.
