# 2026-12-22 — App Usage Dashboard (dummy screen, sample data)

Branch `feature/app-usage-dashboard` (off charan-release 2e78dd62), worktree `../starlabs-angular-app-usage`.
Source design: the "App Usage Dashboard" artifact (weekly usability report as a screen).
Plan (draft, not yet approved): `~/.claude/plans/2026-12-22-app-usage-dashboard.md`.

## What landed
- Route `/app-usage` → `src/app/App Usage/app-usage-dashboard/` (standalone component, authGuard only).
- Five tabs: This week, Journeys, People, Recently onboarded, Weekly report; person drawer, send-report dialog,
  CSV export, Word (.doc HTML) download, print. View state lives in query params (Back works, views are shareable).
- All numbers come from `app-usage.sample.ts` — counts match the 18 Dec 2026 weekly report; names, dates and
  outside-app activity are generated samples. No Firestore reads or writes. Notes and report text are saved in
  localStorage only.
- Full-width layout (operator asked; the artifact's 1440px cap removed).

## Why
- Operator: "first build a dummy screen, after that we will plan for the data wiring". Keeping every number a
  filter over one `P` array means wiring = replacing `P` (and the report constants), nothing else.
- Decisions applied: "Most used screen" dropped (no screen tracking in breakthroughs-flutter); actual journey
  names, no merging (BiG ≠ B!G, FTM shown as FTM, not "LYL"); weekly target static 800.

## Production config change (outside the repo)
- `dashboard/vR6m6bDQybRTyHdwMN7e` ("Participant Profiles Management") `children` += `{label: "App Usage Dashboard",
  route: "/app-usage", icon: "accessibility", roles: ["admin"], profileid: [], showInSidenav: false}` — operator:
  "give access to admins first". Hidden from the side menu because production does not have the route yet.

## Revert guide
| Change | How to revert |
|---|---|
| Screen + route | Delete `src/app/App Usage/`; remove the `app-usage` line from `src/app/app.routes.ts` |
| Prod route access | Remove the `/app-usage` child from `dashboard/vR6m6bDQybRTyHdwMN7e.children` (Route configuration screen or console) |
| Full width | In the component CSS, set `.top>div`, `main`, `footer` back to `max-width:1440px;margin:0 auto` |

## Pending
- Data wiring plan (nightly roll-up vs live; crash numbers manual vs Crashlytics reporting API).
- Roles beyond admin (operator), side-menu visibility once released.
- e2e coverage (hook prefix `aud`) before any push.

## Later the same day — live crash numbers (box 4), test project only
- Operator: "get the data from Crashlytics", "do it for test now". Read-only: no data written anywhere.
- New callable Cloud Function `appUsageCrashStats` (starlabs-cloud-function, branch `feature/app-usage-crash-stats`,
  worktree `../starlabs-cloud-function-app-usage`) deployed to **starlabs-test only**. Admins only; returns crashes +
  users affected for the last completed Fri 8 pm → Fri 8 pm IST week, Android + iOS. The Crashlytics API was already
  enabled on starlabs-test. Production: nothing deployed, API still off.
- Screen: "App crashes" row + crash dialog now call the function; no last-week number (boxes 1–6 = this week only).
  On a project without the function it shows "Not available" instead of a number.

| Change | How to revert |
|---|---|
| Function on starlabs-test | `firebase functions:delete appUsageCrashStats --project starlabs-test` |
| Screen wiring | Remove `loadCrashes`/`crash` from the component and restore the static crash row |
| Test route access (starlabs-test) | Remove the `/app-usage` child from starlabs-test `dashboard/vR6m6bDQybRTyHdwMN7e.children` (approved write, 2026-12-22) |
| Dev server on starlabs-test | `src/environments/environment.development.ts` (untracked) swapped to the starlabs-test file; restore from `environment.development.prod-backup.ts.bak` |

Verified on starlabs-test (logged-in admin): crash row = 4, dialog "4 crashes, 1 users affected", Android 4/1, iOS 0/0,
week 11 Dec 20:00 → 18 Dec 20:00 IST — identical to a direct Crashlytics query for the same window.
Note: `credentials/starlabstest.json` in SalesCRM-Scripts is project `test-environment-841c3`, NOT starlabs-test
(that is `starlabstest-19.json`).

## 2026-12-23 — live data wiring on starlabs-test
- Plan approved for test (`specs/plans/2026-12-23-app-usage-dashboard.md`, §6 = how every number is calculated).
- `app-usage.data.ts` = read-only data layer (server counts + week's loginlog / FCM_token reads); `app-usage.util.ts` = labels;
  sample file removed. Screen follows every box decision (this week only, Active + Non active + Discontinued app users,
  no Change column, nothing hidden, no outside-app activity, automatic report, current-month onboarding first).
- Approved writes done: 3 composite indexes in starlabs-test (participant metadata). Notes write (remarks) built, not exercised.
- Found: 3 test participants without a `testuser` field → rule is now `testuser == false` on both server and browser sides.

| Change | How to revert |
|---|---|
| Live wiring | Restore the dummy: `git checkout` of the component files from the earlier state (needs approval), or delete `app-usage.data.ts`/`app-usage.util.ts` and rebuild from the journal |
| Test indexes | `gcloud firestore indexes composite delete <id> --project starlabs-test` for the three `participant metadata` indexes |
| Test index for new users | `loginlog` (profileid ASC, date ASC) in starlabs-test (approved 2026-12-23) — delete with `gcloud firestore indexes composite delete <id> --project starlabs-test` |

New users: counts only earlier **phone** login rows (not web); no sort in the query, so the one ascending index is enough. Verified 1 of 15.

## Crashlytics API on production (2026-12-23)
- Operator: "ok turn on the API". Enabled `firebasecrashlytics.googleapis.com` on `fir-sample-aae4a`. A settings change only:
  no data written, no function deployed, and phones send crashes through a separate service, so nothing else changes.
- Check (read-only): week 11 Dec 20:00 → 18 Dec 20:00 IST, Android 23 crashes / 11 users, iOS 1 / 1.
- Access check (read-only): all 177 prod functions run as `981686130457-compute@developer.gserviceaccount.com`, which has
  `roles/editor` — that includes `firebasecrashlytics.issues.list` / `data.get`, the same setup that works on starlabs-test.
  No role change needed. Still on hold: deploying `appUsageCrashStats` to production.

| Change | How to revert |
|---|---|
| Crashlytics API on prod | `gcloud services disable firebasecrashlytics.googleapis.com --project=fir-sample-aae4a` |

## A&H members + production deploy (2026-12-23)
- Operator: "add ahmember role also and deploy the function" → test and production; "Yes, add it" for the route.
- `appUsageCrashStats` now allows `admin` or `ahmember` (same `users_roles` flags the rest of the app uses).
  Redeployed to starlabs-test, then deployed to production (`--only functions:appUsageCrashStats`, nothing else).
  First prod try failed with a temporary "Cloud Runtime Config" error before upload; the retry succeeded.
- Route config: `ahmember` added to the `/app-usage` child's `roles` in `dashboard/vR6m6bDQybRTyHdwMN7e` in both
  projects (written with an updateTime precondition; children count unchanged 18 / 20).
- Check: both endpoints refuse an unsigned call ("Sign-in required."). Not yet seen: the prod screen's crash row
  for a signed-in admin or A&H member.

| Change | How to revert |
|---|---|
| Function in production | `firebase functions:delete appUsageCrashStats --project fir-sample-aae4a` |
| ahmember in the function | Set `ALLOWED_ROLES` back to `["admin"]` and redeploy |
| ahmember route access (test + prod) | Remove `ahmember` from the `/app-usage` child's `roles` in `dashboard/vR6m6bDQybRTyHdwMN7e` |

## Sidenav (2026-12-23)
- Operator: "show it in the sidenav" → `showInSidenav: true` on the `/app-usage` entry in **starlabs-test** only.
- Production stays `false` until the screen is released (operator: "turn it on when the screen is released"),
  so admins don't get a menu link to a page the live site doesn't have yet. **Release step: flip prod to true.**

| Change | How to revert |
|---|---|
| Sidenav link (starlabs-test) | Set `showInSidenav: false` on the `/app-usage` child in `dashboard/vR6m6bDQybRTyHdwMN7e` |

## Production indexes + phone-only login query (2026-12-23)
- Operator: "yes create the indexes in prod" → the 3 `participant metadata` indexes and `loginlog` (profileid, date)
  created in fir-sample-aae4a (all READY).
- Why prod loaded slowly (read-only measurement): the screen downloaded every `loginlog` row of the last 30 days —
  16,247 rows ≈ 90 MB as JSON, ~4 KB of each 5.5 KB row being `deviceinfo`; participant lookups ran in series;
  204 server counts (50 journeys × 2 statuses × 2).
- Operator: "take only mobile platform, dont include web … in login log" → both `loginlog` queries (30 days, live
  24 h) now filter `device_os in ['android','ios']` on the server. New index `loginlog` (device_os ASC, date ASC)
  in starlabs-test and production. Checked against the old `isMobile` rule: 0 phone rows dropped (test 57/57,
  prod 14,113/14,113); prod stops downloading ~4,350 web rows (~24%). The `deviceinfo` weight is still there —
  only a server function (option B, not approved) removes that.

| Change | How to revert |
|---|---|
| Prod indexes (4) | `gcloud firestore indexes composite delete <id> --project fir-sample-aae4a` — ids CICAgIS8sY0K, CICAgJiVj54K, CICAgOiPwI8K (participant metadata), CICAgNjEy44K (loginlog profileid+date) |
| Phone-only filter | Remove the `phone` where-clause from the two `loginlog` queries in `app-usage.data.ts` |
| loginlog (device_os, date) index | Delete in both projects with `gcloud firestore indexes composite delete <id>` (only after removing the filter) |

## loginlog via REST with a field list (2026-12-23)
- Operator chose "Browser + REST with a field list" over a server function. WHY REST: the Firebase browser SDK has
  no field selection (it caches whole documents), but Firestore's REST `runQuery` takes a `select` field list and
  accepts the signed-in user's Firebase ID token, so the same security rules apply and no new function is needed.
- `loginRows()` in `app-usage.data.ts`: phone rows only (device_os IN android/ios), fields profileid, uid, email,
  date, device_os, deviceinfo.userAgent; the 30-day range is cut into 8 slices fetched in parallel; the live 24 h is
  one request. Emulator builds call the emulator host. Billed reads unchanged (1 per row); only bytes drop.
- Checked on starlabs-test (port 4380, operator's Chrome, own tab): 158 · 15/11/27/105 · Active 13/11/22/75 ·
  Non active 2/0/5/30 · New users 1 — identical to the verified numbers; 24 h live 7. 9 runQuery calls, slowest
  0.36 s, no console errors. Prod size (read-only, same query): 12,394 phone rows = 8.2 MB JSON (was ~69 MB).
- Not yet seen: the screen on production data in a browser.

| Change | How to revert |
|---|---|
| REST login reads | Replace the two `this.loginRows(...)` calls with the SDK `getDocs(query(collection(fs,'loginlog'), where('device_os','in',['android','ios']), …))` from commit 19218a8a, and delete `loginRows()` / `decode()` |

## Participants, FCM_token and new users via REST (2026-12-23)
- Prod preview after the loginlog fix still took ~1½–2½ min (operator's Chrome, own tab). Login rows + counts were
  done by 8.6 s; the rest was SDK reads of whole documents: participant lookups = 1,355 ids → 46 sequential
  `in` batches × ~10.8 KB docs (~14.6 MB), FCM_token 2,239 + ~914 full docs (~14 MB), new users 667 × up to 60
  full login rows. (Persistent cache was ruled out: the app uses the memory cache.)
- Operator: "Build all three". One `rest()` helper (runQuery + field list + user's ID token) now serves:
  1. **Participants** — ONE query for every `participant metadata` row with status active / non active /
     discontinued, 13 fields (prod 3,506 rows ≈ 3.2 MB). Event → person matching is in memory (profile id, user id,
     email, as before); `allPeople()` reuses it. Notes (`remarks`) are no longer in that load: the drawer reads them
     with one `getDoc` when it opens ("Loading notes" until then).
  2. **FCM_token** — the two 30-day reads and the per-page "last opened" read ask only for the fields used.
  3. **New users** — the per-user earlier-login check asks only for the phone-check fields.
  Server counts unchanged (operator's earlier choice). No new index, function or write.
- Edge: a phone event whose profile id belongs to a participant-metadata row with another status (e.g. lead) now
  falls through to the user-id / email match instead of stopping there. Counts unchanged on test.
- Checked on starlabs-test: 158 · 15/11/27/105 · Active 13/11/22 · New users 1 (24 h live 8); ready in 6.5 s;
  "no app" list 105; drawer notes load; no console errors. Prod timing: after push.

| Change | How to revert |
|---|---|
| REST participants / FCM / new users | `git revert` this commit (back to 03513c11's SDK reads) |
- Prod preview after 0292e9ef (operator's Chrome, own tab): screen ready in **11.8 s** (was ~1½–2½ min), incl. app
  boot and sign-in; New users (14) filled in at 29 s. Numbers vs the earlier prod run: 2,940 · 668/309/1,272/691
  (was 667/309/1,272/692), 30 days 977 (was 976): one person moved from "no app" to "used".
- Found (read-only script reproducing both matchers, old 667 / new 668): one person has TWO participant-metadata
  records with the same email — `fQlKiqUr4Ppnc3gHhfn7` (the app account: owns the login rows' profile id and
  firebaseuserref, but has NO customerstatus) and `qZ0KGvgC5A0AIYdaXZTK` (non active, not registered). Old matcher
  stopped at the first record (no status → skipped); the new one only knows the 3 statuses, so it falls through to
  the email and finds the non-active record. They opened the app 4 times in the week, so "used" is the truer
  answer; the duplicate record itself is a data issue (merging it is a write → operator's call).
