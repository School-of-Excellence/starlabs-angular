# App Usage Dashboard — build plan

> **Status (2026-12-23): approved for building the data wiring on `starlabs-test` only.** Production (deploy, Crashlytics API, indexes, release) is discussed separately later. Read-only except the approved box 9 notes write.

Source design: artifact "App Usage Dashboard" (claude.ai/artifact/TDothG2geW2rasFC55sR6m) — 5 tabs:
This week · Journeys · People · Recently onboarded · Weekly report. Prototype counts = 18 Dec weekly
report; names, screens, outside-app activity and onboarding dates are samples.

Rule carried from the weekly report: mobile only (Android + iOS); participants = `participant metadata`
with customerstatus active / non active / discontinued, test users excluded; every number overall +
split by status; "has the app" = Participant Intelligence registered rule (`firebaseuserref != null`).

## 1. Feature → what already exists → what to build

| # | Artifact feature | Already in the codebase (reuse) | To build |
|---|---|---|---|
| 1 | Participant list, journey per status, status filter | PI `participant-intelligence.component.ts`: load + map `participant metadata` :1853-1895, journey rule :1869-1870, `applyFilters` :1047 (exported), `matchesSearch` :1034 | Import PI's pure helpers; no new loader |
| 2 | "Has the app" / "Does not have the app" | PI registered rule :1878 (`firebaseuserref != null`), filter :781 | Nothing (same rule) |
| 3 | Used this week / this month only / silent 30+ days / last 24h / last 30 days / new users / last-week numbers | Logic exists only in Node: `SalesCRM-Scripts/dashboards.js` `journeyUsabilityReport` (loginlog + FCM_token, mobile filter). Angular readers of the same data: eiflixoperationsdashboard :694-757, overall-dashboard :920-975 (6-month token rule) | **Nightly Cloud Function rollup** (new) in `starlabs-cloud-function`, template `seAtcUsageRollup` (`se_atc_usage.js`:290). Writes per participant `participant metadata.appusage {firstUsed, lastUsed, platforms, usedDays7, …}` + one weekly snapshot doc for last-week/30-day comparisons. Reading 136k `loginlog` docs in the browser is too slow (minutes) |
| 4 | Journeys tab (sort chips, hide <20, change vs last week) | — | New view over the rollup |
| 5 | People table: search, sort, paging, select, export | PI `ParticipantTableComponent` :8411 (sort :8414, page sizes :8509), selection signal :2584, Excel export :9725 (`xlsx`) | Lighter table for this screen (PI's is tied to its column config); copy the export pattern |
| 6 | Person drawer | `participant-slideover.component.ts` (Journey Onboarding, ~2,000 lines, MatDialog) already shows journey, products, events, appointments, tickets for one person | Add an "App usage" block to the slideover (last opened, platform) |
| 7 | Notes on a person | PI remarks: `participant metadata.remarks` arrayUnion `{date, note, givenby}` :2148-2153 | Reuse the same field (notes show in PI too) |
| 8 | Last activity outside the app | Data exists: `event participation request` (profileid), `appointments` (bookedby ref), `wati logs` (replies by phone, CF `watiResponseCapture`), `healthtracker_touchpoint` | Add "last outside-app activity" to the nightly rollup |
| 9 | Most used screen | Not tracked (`firebase_analytics` commented out, breakthroughs-flutter `pubspec.yaml`:135) | **Dropped** (decision 1) |
| 10 | Recently onboarded (by onboarding call completed date) | `participantjourneyproduct.onboardedtime` (written by `onboarding-remark.component.ts`:263), read in `onboarding-pipeline.component.ts`:533 | Copy latest `onboardedtime` into the rollup; month-by-month view |
| 11 | Weekly report tab: auto summary, bugs, reasons, priority actions | Node fills the Word template today (`journeyUsabilityReport`) | Save inputs per week in Firestore (new collection → **prod rules allowlist entry needed**) |
| 12 | Crashes (17 / 12 users) | Crashlytics collects crashes (console works). Its reporting API (`firebasecrashlytics.googleapis.com`) returns 403 "disabled" on prod; BigQuery export dataset empty | Manual entry box, unless the reporting API is enabled (open question A) |
| 13 | Send report (copy for channel), Print/PDF, Download for Word | Print-window pattern `view-prescribed-atc.component.ts`:1848; plain `writeText` copy only | HTML copy + Word (.doc HTML) download — new, small |
| 14 | Charts / KPI cards | `ng-apexcharts`; KPI card pattern in `eiflix-telemetry` :374 | New CSS from the artifact (light blue) |
| 15 | Route + access | Route pattern `app.routes.ts`:238; `roleGuard([...])` `role.guard.ts` (used :132) | `app-usage` route with authGuard only; operator adds roles (decision 3) |
| 16 | URL state (Back works, shareable views) | Not in PI | Query params via Router |
| 17 | Telemetry events (number_clicked, report_exported, …) | `telemetry_logs` exists (EiFlix only) | Decide: reuse or skip |
| 18 | e2e coverage | Hub suites + `screen-e2e-coverage` skill | New suite/spec with one hook prefix, seeded emulator world |

## 2. Phases

| Phase | Scope | Repo |
|---|---|---|
| 0 | Nightly rollup CF + weekly snapshot + rules entry; port logic from `journeyUsabilityReport` | starlabs-cloud-function |
| 1 | Screen shell, route, This week, Journeys, People (+ slideover usage block, remarks, export) | starlabs-angular |
| 2 | Recently onboarded | starlabs-angular (+ rollup field) |
| 3 | Weekly report tab (inputs saved per week, crash entry, copy / print / Word) | starlabs-angular |
| 4 | e2e suite, then push | starlabs-e2e-tests + angular |

## 3. Decisions (operator, 2026-12-22)

1. Most used screen: dropped.
2. Crashlytics: on (collecting). See open question A for the reporting API.
3. Access roles: operator configures; route ships with authGuard only.
4. Report history / send channel: discuss later.
5. Journeys: use the actual journey names in the system. No merging (BiG vs B!G, WiSH vs W!SH stay separate), no renaming (no "LYL" row unless a journey has that name).
6. Weekly target: static 800 for now; discuss later.
7. Branch: `feature/app-usage-dashboard` off charan-release (2e78dd62), worktree `../starlabs-angular-app-usage`.

## 4. Open questions

A. Crash numbers on the screen: manual entry, or enable the Crashlytics reporting API on fir-sample-aae4a so the roll-up can fetch them (prod setting change)?
B. Usage numbers: nightly Cloud Function roll-up (recommended; needs a branch in starlabs-cloud-function and a prod deploy) or computed live when the screen opens (slow: ~136k loginlog docs)?

## 5. Data plan, box by box (in progress)

| # | Box | Decision |
|---|---|---|
| 1–6 | This week tab | **This week's data only** — no last-week / previous-30-days comparisons (operator, 2026-12-22) |
| — | **Who counts as a participant** | **Active + Non active customers, plus Discontinued customers who used the app in the last 30 days up to the week end** (operator, 2026-12-23). Discontinued customers not using the app, and every other status, are excluded from every count (total included). Discontinued journey = last subscribed journey. Journey: active → ongoing journey, non active → last completed journey. Test users excluded. |
| — | Week definition | **Friday 8:00 pm to the next Friday 8:00 pm** (operator, 2026-12-22); timezone assumed IST |
| — | Which week is shown | **Last completed week** (fixed until the next Friday 8 pm), also when opened midweek |
| — | How numbers load | **Server counts** (`getCountFromServer`) wherever possible; clicking a number loads that list's people (overview) |
| 1 | Used the app this week | Participants = `participant metadata` (active + non active only, no test users, PI journey rule). Used = distinct participants with ≥1 Android/iOS record in `loginlog` or `FCM_token` in the week (join profileid → uid → email). Target 800 static. |
| 2 | Who is using it, and who is missing | 4 groups for the week: used this week / used in the 30 days to week end but not this week / **"Registered, no app use in 30 days"** (renamed) / does not have the app (not registered, PI rule). Groups never overlap. |
| 3 | Do this next | Derived from box 2 groups for the selected status (default Active). No extra data. |
| — | Weekly data accuracy | Read-only now (small undercount of the last completed week is known). **Separate planning session later** (operator, 2026-12-22). |
| 4 | Also this week | **Opened in the last 24 hours = live** (real last 24 h, `FCM_token` phone records). **Used in last 30 days** = 30 days to week end, no "before". **New users** = first-ever phone use in the week (per-person "earlier loginlog?" check). **Crashes = from Crashlytics** (operator) — needs approvals, see below. **Bugs row removed.** |
| 4b | Crash names | **Not shown.** Crash events carry no user (`user = null`); the Flutter app never sets a Crashlytics user id. **No Flutter change** (operator, 2026-12-23). Crash number = count only; built + verified on starlabs-test via `appUsageCrashStats`. |
| 5 | By customer status | Rows **Active, Non active, Discontinued (app users only), Total**. Participants + registered = server counts per status; usage columns = week's app data split by status (fetch only the users' metadata). Status = current status (no snapshot, read-only). |
| 6 | What changed since last week | **Replaced** by "Journeys with the most people not using the app": top 7 ranked by **count**, each also showing the **%** of the journey not using; click = that journey's not-using list |
| 7 | Journeys table | One row per journey, **all journeys shown (nothing hidden)**. Columns: participants (server counts: active by ongoing journey, non active by last completed + discontinued app users), used this week + %, used in 30 days not this week, registered no app use in 30 days (server count of registered minus usage), no app + % (server counts), not using, split bar. **No Change column, no "Biggest rise" chip** (operator, 2026-12-23). Sort chips: most not using / lowest usage % / most without the app + column-header sort. ~4 server counts per journey. |
| 8 | People list | Loaded on click only. Usage lists = participant records of those people (batched); "No app" = server query of unregistered active/non active; "Registered, no use" = registered minus usage set; "Everyone" = all participants. Columns: name, journey, status, **last opened** (from week data, else `FCM_token` lookup for the current page of 25). **"Last activity outside the app" dropped** (operator, 2026-12-23). Search / sort / pages of 25 / select / export in the browser. |
| 9 | Person drawer | Name, journey, status, this week's group + next step, last opened, has the app (registered), onboarded (`participantjourneyproduct.onboardedtime`, one read), previous/next person, **Open full profile** (`/userprofile/:id`, as PI). "Used it last week" dropped. **Notes = option B, APPROVED WRITE** (operator, 2026-12-23): show existing `participant metadata.remarks` and add a note with the **same format as Participant Intelligence** — `update({ remarks: arrayUnion({ date: new Date(), note, givenby: <logged-in profileid> }) })` (PI `persistRemark`, participant-intelligence.component.ts ~2148). Only this one write is approved. |
| 10 | Recently onboarded | Date = each person's **latest** `participantjourneyproduct.onboardedtime` (operator, 2026-12-23). **Opens on the current month only** (reads just that month's onboardings); choosing 3 / 6 / 12 months or another month loads that range then (operator). Because the date is the LATEST one, a past month reads onboardings from that month up to today (so someone re-onboarded later is counted in the later month, not twice). Same participant rule; 4 groups reuse boxes 1–2 data; distinct people counted in the browser (a server count would count purchases). Month-by-month table loads with the range chosen. Click = people with an Onboarded column. |
| 11–13 | Weekly report tab | **Fully automatic, read-only** (operator, 2026-12-23): summary = boxes 1–4 numbers (crash from `appUsageCrashStats`); priority actions = top 3 journeys picked from the numbers, **no typed action/owner**; Send report (copy) / Print / Download for Word built in the browser. **Dropped:** typed text + saving it, "Why active users went up or down" (no last-week numbers anywhere), the bugs question. |

### Data shape that makes server counts possible (proposed)
> **SUPERSEDED (operator 2026-12-22): READ-ONLY. No writes of any kind — no fields on `participant metadata`, no new collection, no job — unless the operator approves first.** The field list below is NOT to be built. Approach = reads only: server `count()` on existing fields where possible, browser-side counting of the week's `loginlog` / `FCM_token` reads for usage.
Firestore `count()` counts documents, not distinct people across `loginlog` + `FCM_token`. So a weekly job
(Friday 8 pm IST, Cloud Function) stamps each participant's result on `participant metadata`:

| Field | Meaning |
|---|---|
| `appusage.week` | week id, e.g. `2026-12-18` (week-end date); counts filter `appusage.week == <last week>` |
| `appusage.group` | `used` / `month` / `silent` / `noapp` for that week |
| `appusage.status` | customer status at stamping time (active / non active / discontinued) |
| `appusage.journey` | journey by the PI rule at stamping time |
| `appusage.isnew` | first ever app use fell in that week |
| `appusage.lastopened` | last mobile app use (timestamp) |

Every box number = `count()` on `participant metadata` with equality filters (week, group, status, journey).
Clicking a number = the same query with `getDocs` → the people list. Counts and lists can never disagree.
Journeys table: ~43 journeys × 6 columns ≈ 260 count queries per load (fast, billed 1 read per 1,000 matches) —
alternative: the job also writes one summary doc per week (1 read). Decide when we reach box 7.

### Crashes from Crashlytics (box 4) — needs operator approval before anything is done
The browser cannot call Crashlytics. Read-only path, two production changes (no data written):
1. Enable the **Firebase Crashlytics API** (`firebasecrashlytics.googleapis.com`) on `fir-sample-aae4a` — today it answers 403 "disabled".
2. Deploy one **read-only callable Cloud Function** (e.g. `appUsageCrashStats(weekStart, weekEnd)`) that asks the Crashlytics reports API for crash events + users affected for `com.soe.launchyourlegacy` (Android) and `com.app.launchyourlegacy` (iOS) and returns the two numbers. It writes nothing.
Caveat: the reports API is `v1alpha` (the one firebase-tools uses), so Google may change it. Alternative: Crashlytics → BigQuery export (console setting) + a function querying BigQuery (stable, but BigQuery cost and a day's delay).

---

## 6. Calculation spec — how every number is worked out

Read-only except the one approved write (box 9 notes). All times IST unless stated.

### 6.0 Shared definitions (used by every box)

**Time windows**
| Name | Definition |
|---|---|
| `E` (week end) | The most recent **Friday 20:00 IST** that is ≤ now. Before Friday 20:00 it is the previous Friday. |
| `S` (week start) | `E − 7 days` |
| `W` (the week) | `[S, E)` — the last completed week; does not move until the next Friday 20:00 |
| `M30` (the 30 days) | `[E − 30 days, E)` |
| `L24` (live) | `[now − 24 h, now)` — the only window tied to *now* (box 4 "Opened in the last 24 hours") |

**Phone app record** — a document counts as phone-app use only if `isMobile(doc)`:
1. `deviceinfo.userAgent` is set → **not** mobile (web app).
2. else `device_os` is exactly `"android"` or `"ios"` (lowercase, written by the Flutter app) → mobile.
3. else `device_os` is set to anything else (`web`, `Windows`, `macOS`, `Android` capitalised from the web app…) → not mobile.
4. else (no `device_os`) mobile only if `deviceinfo` has `manufacturer`, `brand`, `systemName` or `utsname` (Flutter device fields).

**App-use events** (each gives a time `t`):
| Source | Query | Times used |
|---|---|---|
| `loginlog` | `date >= E − 30d` and `date < E` (one range query), mobile rows only | `date` |
| `FCM_token` | `last_modified >= E − 30d` **and** separately `created >= E − 30d`, mobile docs only | `last_modified`, `created` |
| `FCM_token` (live) | `last_modified >= now − 24h`, mobile only | `last_modified` (box 4 only) |

`usedIn(window, p)` = at least one event of person `p` with `t` inside the window.

**Matching a record to a person** (first that hits):
1. `profileid` — `loginlog.profileid` / `FCM_token.profile_ref` doc id = participant `profileid`
2. `uid` — `loginlog.uid` / `FCM_token.uid` = participant `firebaseuserref` doc id
3. `email` — lower-cased, trimmed `email` on both sides
Records that match nobody are ignored (coaches, staff, deleted profiles).

**Who counts — the participant set `P`** (from `participant metadata`, `testuser == false`):
| Customer status | In `P` when | Journey (`J(p)`) |
|---|---|---|
| `active` | always | `activejourneyname`, else `journey/<activejourney>.journey` |
| `non active` | always | `lastcompletedjourneyname`, else `journey/<lastcompletedjourney>.journey` |
| `discontinued` | only if `usedIn(M30, p)` | `lastsubscribedjourneyname`, else `journey/<lastsubscribedjourney>.journey` |
| anything else | never | — |
Unresolved journey → `"(no journey)"` (shown as its own journey).
Status = the **current** value of `customerstatus` (no snapshot exists).

**Registered** `R(p)` = `firebaseuserref != null` (Participant Intelligence rule).

**The four groups — every person in `P` is in exactly one:**
| Group | Rule |
|---|---|
| `used` | `usedIn(W, p)` |
| `month` | `usedIn(M30, p)` and not `usedIn(W, p)` |
| `regSilent` ("Registered, no app use in 30 days") | `R(p)` and not `usedIn(M30, p)` |
| `noapp` ("Does not have the app") | not `R(p)` and not `usedIn(M30, p)` |
Usage wins over registration: someone not registered who used the app is `used`/`month`, not `noapp`.
Discontinued people in `P` are always `used` or `month` (that is why they are in `P`).

**Server counts vs browser counts**
| Number | Counted on the server (`getCountFromServer`) | Counted in the browser |
|---|---|---|
| Active / Non active participants (total, per journey) | yes: `customerstatus == X`, `testuser == false` (+ `activejourney == id` / `lastcompletedjourney == id`) | — |
| Registered Active / Non active (total, per journey) | yes: same + `firebaseuserref != null` | — |
| Anything about app use, Discontinued, new users, onboarding | — | yes (needs distinct people across `loginlog` + `FCM_token`) |
Then: `regSilent = Registered − (registered people who used the app in M30)`, `noapp = (Participants − Registered) − (unregistered people who used the app in M30)` — per status / per journey.
⚠ The `firebaseuserref != null` counts combined with status/journey equality filters may need **composite indexes** — creating an index is a production config change → needs approval before build.

**Reads on opening the This week tab** (≈): server counts ~6; `loginlog` 30-day range (a few thousand rows); `FCM_token` two 30-day ranges + 24-h range (≈1–2k); `participant metadata` of matched users only, by id in batches of 30 (≈1k); crash function (1 call).

### 6.1 Box 1 — Used the app this week
| Shown | Formula |
|---|---|
| Big number `U` | `|{p ∈ P : usedIn(W, p)}|` = size of group `used` |
| Participants `N` | `count(active) + count(non active) + |{discontinued p : usedIn(M30, p)}|` |
| "That is x% of N participants" | `U / N`, 1 decimal |
| Bar + "n to go" | `min(100%, U / 800)`; `max(0, 800 − U)` to go, else "Target reached" (800 static) |
| With a journey/status filter | same formulas restricted to that journey/status; target text replaced by "covers all participants" |
No last-week comparison (decision).

### 6.2 Box 2 — Who is using it, and who is missing
| Shown | Formula |
|---|---|
| 4 cards + stacked bar | sizes of `used`, `month`, `regSilent`, `noapp` (they add up to `N`) |
| % on each card | `group / N`, whole number |
| "x are Active" on each card | same group restricted to `customerstatus == active` |
| "n did not use it this week" | `N − U` |
| Click a card / bar segment | opens that group's people (box 8) |

### 6.3 Box 3 — Do this next
Status `s` = the status filter, else **Active**. Rows (a row with 0 people is hidden):
| Row | Number |
|---|---|
| "<s> customers slipped this week" | `|month ∩ status s|` |
| "<s> customers with no app use in 30 days" | `|regSilent ∩ status s|` |
| "<s> customers without the app" | `|noapp ∩ status s|` |
First row text, no filter: "If `800 − U` of them come back, you reach 800" when `800 − U > 0`.

### 6.4 Box 4 — Also this week
| Shown | Formula |
|---|---|
| Opened in the last 24 hours (live) | `|{p ∈ P : a mobile FCM_token of p has last_modified in L24, or a mobile loginlog row in L24}|` |
| Used in the last 30 days | `|{p ∈ P : usedIn(M30, p)}|` = `used + month` |
| New users | `|{p ∈ used : no mobile loginlog row with date < S and no mobile FCM_token with created < S}|` — one small "earlier record?" check per person in `used` (`loginlog` where `profileid == p`, `date < S`, limit 1; same by `uid`) |
| App crashes | `appUsageCrashStats({weeksAgo: 0})`: Σ over Android + iOS of Crashlytics `topOperatingSystems` (fatal) for `W` → `eventsCount` = crashes, `impactedUsersCount` = users. "Not available" if the call fails. No names (crash events carry no user). |
Bugs: removed.

### 6.5 Box 5 — By customer status
Rows Active, Non active, Discontinued (app users only), Total. Columns per row `s`:
| Column | Formula |
|---|---|
| Participants | Active / Non active: server count; Discontinued: `|{discontinued p : usedIn(M30, p)}|` |
| This week / Used in 30 days, not this week / Registered, no use / No app | the four groups restricted to `s` (Discontinued: last two are always 0) |
| Total | column sums (= box 2) |

### 6.6 Box 6 — Journeys with the most people not using the app
For each journey `j`: `N_j` (participants), `U_j` (used this week), `not_j = N_j − U_j`, `pct_j = not_j / N_j`.
Top 7 by `not_j` (ties → larger `N_j`), bar length `∝ not_j / max(not_j)`, label "`not_j` of `N_j` (`pct_j`)". Click → that journey's "did not use it this week" people.

### 6.7 Box 7 — Journeys table (all journeys, nothing hidden)
Per journey `j`:
| Column | Formula |
|---|---|
| Participants `N_j` | `count(active, activejourney == id_j) + count(non active, lastcompletedjourney == id_j) + |discontinued users whose J(p) = j|` (server counts + browser) |
| Used this week (+%) | `U_j`, `U_j / N_j` |
| Used in 30 days, not this week | `|month ∩ j|` |
| Registered, no app use in 30 days | `Registered_j − (registered people of j who used the app in M30)` |
| No app (+%) | `(N_j(A+NA) − Registered_j) − (unregistered people of j who used the app in M30)`, `/ N_j` |
| Not using | `N_j − U_j` |
| Split bar | the four groups of `j` as one bar |
Sorts: most not using (default, `not_j` desc), lowest usage % (`U_j/N_j` asc), most without the app (`noapp_j` desc), any column header. ~4 server counts per journey.

### 6.8 Box 8 — People list
| Item | How |
|---|---|
| Who is in a list | exactly the people behind the clicked number (same set expression as the count — a count can never differ from its list) |
| Usage lists (`used`, `month`, 30 days, 24 h, new) | the already-loaded matched users |
| `noapp` / `regSilent` / Everyone | server query of `participant metadata` (`customerstatus in [active, non active]`, `testuser == false`, + `firebaseuserref == null` for no app) minus users; plus Discontinued users for Everyone |
| Columns | Name, Journey `J(p)`, Customer status, **Last opened** |
| Last opened | latest mobile event time of `p` in the loaded data; if none, max `last_modified` of `p`'s mobile `FCM_token` docs, looked up for the 25 rows on the page; none → "No app use found" |
| Default order | usage / not-using lists: most recently opened first; others: name |
| Search, sort, pages of 25, select, export | in the browser on the loaded list (export looks up Last opened for every row) |

### 6.9 Box 9 — Person drawer
| Item | How |
|---|---|
| Name, journey, status | loaded record |
| Group + next step | `used` → "Doing well. Nothing to do." · `month` → "Send a reminder of their next step." · `regSilent` → "Call, or send a strong reason to return." · `noapp` → "Help them install by WhatsApp or a call." |
| Last opened | as box 8 |
| Has the app | `R(p)` → Yes / No |
| Onboarded | latest `onboardedtime` of `participantjourneyproduct` where `profileid == p` and `onboarded == true` (one read) |
| Open full profile | link `/userprofile/<profileid>` |
| Notes | list = `participant metadata.remarks` (newest first); **Add note = the approved write**: `update(participant metadata/<profileid>, { remarks: arrayUnion({ date: new Date(), note, givenby: <logged-in profileid> }) })` |
| Previous / Next person | moves through the current list |

### 6.10 Box 10 — Recently onboarded
| Item | How |
|---|---|
| Onboarding date `O(p)` | latest `onboardedtime` over `p`'s `participantjourneyproduct` docs (`onboarded == true`) |
| Read | `participantjourneyproduct` where `onboardedtime >= rangeStart` (fields: `profileid`, `onboardedtime`). Opens with **current calendar month**; another range/month reads from its start **up to today**, so a later re-onboarding moves the person to the later month |
| People in range | `{p ∈ P : O(p) in range}` (distinct people, browser) |
| Big number + bar | `|range|`, `|range ∩ used|` (+%), not using = `|range| − |range ∩ used|` |
| 4 group cards | the four groups restricted to the range |
| Month-by-month table | for each month in the loaded range: onboarded, used this week (+%), not using (+%), month, regSilent, noapp |

### 6.11 Boxes 11–13 — Weekly report (automatic)
| Line | Text (all numbers as above, plus the status split) |
|---|---|
| Total participants | `N` (Active a, Non active b, Discontinued c) |
| Is the app live? | "Yes. <L24 count> opened it in the last 24 hours (x% of N)" |
| Unique users this week | `U` (x% of N) + status split |
| Used in the last 30 days | `used + month` (x%) + split |
| New users | box 4 new users + split |
| Do not have the app | `noapp` (x%) + split + "Most are in <journey with max noapp_j>" |
| Is the app stable? | crashes + users affected from the function, "x% of active users" = `users / U` |
| Priority actions (top 3, journeys with `N_j ≥ 50`) | #1: max `noapp_j` ("n do not have the app, the most of any journey; m did not use it this week"); then lowest `U_j / N_j` among journeys with `N_j > noapp_j` ("Only u of N used it this week (x%)") until 3 |
| Send / Print / Word | built in the browser from these lines + the status and journey tables; nothing saved |

### 6.12 Build notes (2026-12-23, starlabs-test)
- **testuser rule:** a participant counts only when `testuser == false` exactly. Server counts cannot see records missing the field, so the browser side uses the same rule (3 records in starlabs-test lack it; every production record has it).
- **Journey = journey id** (`activejourney` / `lastcompletedjourney` / `lastsubscribedjourney` → `journey.journey`), same as Participant Intelligence and the server counts; empty or unknown id → "(no journey)". Name fields are not used, so a count and its list cannot disagree.
- **Indexes created in starlabs-test (approved):** `participant metadata` (customerstatus, testuser, firebaseuserref), (+ activejourney), (+ lastcompletedjourney). Production needs the same later.
- **New users:** index `loginlog` (profileid ASC, date ASC) created in starlabs-test (approved 2026-12-23). New = used this week and none of their earlier `loginlog` rows (up to 60, by profileid) is a phone-app row. Verified: 1 of 15 on starlabs-test, same as the script.
- Verified against an independent script on starlabs-test (week 11 → 18 Dec): totals, status split, groups, 24 h, onboarding (Dec 2, 12 months 11) all match.
