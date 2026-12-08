# Journal — EiFlix KPI dashboard (2026-12-07)

## Round 1: location and mockup (awaiting operator sign-off; no app code yet)
- **Input:** the data spec `/Users/nanda/Documents/Development/workshop/docs/eiflix-kpi-dashboard-data-spec.md`, from the
  EiFlix Web session's read-only production research.
- **Operator decisions:**
  - **Build now:** KPIs 2 (sign-ups), 3 (first video within 24 h), 4 (avg watch time per user), 5 (completion),
    6 (top videos) and 8 (Day-7 retention).
  - **Coming-soon cards:** 1 (installs) and 7 (top cities). KPI 9 (paid) is out.
  - **Period filter:** Today / Last 7 days / Last 30 days.
  - **Every card:** the total plus a Website | App split.
  - **Active user** = watched at least one video in the period.
  - **Production Firestore is read-only.**
- **Proposed location:**
  - a new screen `/eiflixkpidashboard`, in `src/app/New-Workshop/eiflix-kpi-dashboard/`, next to the EiFlix operations
    dashboard but separate from it. The ops dashboard lists names, emails and phones; marketing gets totals only.
  - **Guard:** `authGuard`, which needs a route-config entry first.
- **Mockup:** `2026-12-07-eiflix-kpi-dashboard/mockup.html`, plain HTML/CSS in the workshop dashboard's theme, with
  `kpi-*` classes (no Bootstrap name collisions).
  - 4 headline cards, then retention + Installs + Top cities, then a Top videos table (by watch time / by completion).
  - Then "How these are counted", and card states (loading / nothing in the period / couldn't load), because each card
    loads on its own.
- **Proposed definitions in the mockup (for the operator to confirm):**
  - App = Android + iPhone + Android TV.
  - Website | App = where the account was created (sign-ups), or where the video was watched (the other cards).
  - Completion = a play reaching 90% (parsed playhead ÷ length; the stored status isn't trusted).
  - Day-7 retention = people who signed up 7 days before the period who watched again 7–13 days after signing up.
    Measured as "watched again" for both website and app, because the website's login log undercounts.
  - "Today" starts at midnight IST.
- **Open question:** do workshop videos watched inside EiFlix count? The mockup includes them.

## Round 2: approved and built (uncommitted; the operator commits)
- **Operator changes at sign-off:**
  - workshop videos count (Library, Home and workshop all count);
  - the split is **Website | Android | iPhone | TV**, not Website | App.
- **Why the phone comes from the login log:**
  - `content analytics` records "eiflixapp" for both phones; the ops dashboard's code notes the same.
  - So an app session's phone is the watcher's latest EiFlix app login (`loginlog.device_os`).
  - No app login → "phone not known" on the card, not a guess.
  - A website login (`app: 'EiFlix Web'` / `eiflixweb: true`) never names a phone.
  - Sign-ups split exactly, by `new_user_data.platform_name`.
- **Built, in `src/app/New-Workshop/eiflix-kpi-dashboard/`:**
  - **`eiflix-kpi.engine.ts`:** all the math, pure.
    - Periods are IST calendar days.
    - First video: within 24 h, with 5 minutes of clock slack.
    - Avg watch: per active person.
    - Completion: ≥ 90% of the parsed playhead ÷ length; median shown.
    - Top 10: by time, or by completion with ≥ 5 plays.
    - Retention: the cohort is the period shifted back 7 days; back = watched on days 7–13.
  - **`eiflix-kpi.data.ts`:** three REST runQuery reads with field masks and the user's ID token.
    - `new_user_data.created`: 37 days.
    - `content analytics.logdate`: 30 days, in 6 parallel slices.
    - `loginlog.date`: 30 days, in 3 slices, filtered to the EiFlix app in memory, because there's no (app, date)
      index.
    - Paged by (field, document name). The emulator is supported.
  - **The component:**
    - each source loads on its own, and each card shows loading / ready / empty / failed;
    - switching the period recomputes from memory;
    - Refresh reads again; Try again re-reads only what failed;
    - hook prefix `ekd-`, `kpi-*` classes, typography pinned against the global Bootstrap / Material sheets.
  - **Route:** `/eiflixkpidashboard`. The operator removed `canActivate:[authGuard]` "for now for test". Before
    production, add the route-config entry, then put the guard back.
- **Tests:**
  - unit 17/17 (engine 11, reads 6);
  - hub `workshops/eiflix-kpi-dashboard.spec.ts` EKD-01..05, 5/5 on the emulator, commit `4615a22`, local, not
    pushed. Its oracle re-implements the definitions from the emulator's documents, independent of the app.
  - Readiness: every `ekd-` hook is covered.
- **Gate note:**
  - `app.routes.ts` is cross-cutting, so every suite applies.
  - The gate reports 65 hooks missing, all from `atc/scope-enhancement-map.spec.ts`. They are on `origin/development`
    (16 commits ahead), not in this branch.
  - The operator should pull `development` before pushing.
- **First attempt at literal hooks:** I passed card ids through a helper, and the gate didn't count them. Rewritten as
  literal `getByTestId('ekd-card-…')` calls (CLAUDE.md rule).
- **Not verified in production yet** (gcloud login expired): that `content analytics` has no OS field of its own,
  the exact TV `platform_name` value, and how many loginlog rows a 30-day read pulls.

## Round 3: "4 sign-ups without a recorded platform" (production read-only check)
- **What it is:** 6 `new_user_data` docs created 31 Oct – 6 Nov 2026 have no `platform_name`. All of them have
  `registrationMethod: emailotp` and `workshoponly: true`.
  - The note showed on the **Day-7 retention** card (30 days): its cohort starts a week before the period, from
    31 Oct, so 4 of the 6 fall in it. No other card's 30-day period includes them.
- **Where they came from:** 5 of the 6 have EiFlix **app** logins (4 Android, 1 iOS); one never logged in or watched.
  - The website has sent `eiflixweb` since 2026-10-09, and `verifyEmailOTPNewUsers` has stored it since 2026-10-13.
  - So these are sign-ups from a phone app build that didn't send a platform. Every sign-up since 6 Nov has one.
- **Operator decision:** "dont do anything". The note stays as it is; nobody is placed by inference.
- **Pending checks, now done:**
  - `content analytics` app rows have no OS / device field of their own (fields: from, lastwatchedtime, logdate,
    platform_name, playlistid, profileid, status, totalruntime, totaltimespend, type, videoid, videoname).
  - TV is "Android TV" (old rows "AndroidTV"); both are mapped.
  - 30-day sizes: content analytics 26,452; loginlog 13,745 (all apps); new_user_data 357.
  - About 250 of every ~1,150 recent sessions have no `platform_name`; they are left out, as the spec says.

## Round 4: figure font (operator: "the fonts are not looking professional", the "383 min" card)
- **The figures were in Playfair Display, whose default numerals are old-style:** 3, 5 and 9 drop below the line, so
  "383" looked uneven next to "min".
- **Now:** the card figures use DM Sans 600, 36px, letter-spacing −0.015em, lining + tabular numerals, with the unit
  at half size. This matches the workshop dashboard's `.wdx-fig-n`. `:host` sets lining/tabular digits for every
  number on the screen.
- **Headings:** "EiFlix KPIs" and "Top videos" stay Playfair, at weight 600, because `index.html` loads Playfair only at
  600 (700 was a synthetic bold).

## Round 5: opens on Last 7 days (operator)
- The default period is now Last 7 days, not Last 30 days (`period: Period = '7d'`).
- Hub EKD-01 asserts it (local commit after `4615a22`). Rerun: EKD 5/5.

## Round 6 (2026-12-08): the Installs card is live (was "Coming soon")
- **Source:** `eiflixinstalls/{yyyy-MM-dd}`, written once a day (21:30 IST) by the cloud function
  `eiflixStoreInstalls` (cloud-function repo, `functions/components/workshop.js`, deployed by the operator on
  2026-12-08) from the official reports: Play Console bulk installs files and the App Store Connect daily Sales
  summary. Field layout: workshop repo `docs/eiflix-kpi-dashboard-data-spec.md` § KPI 1.
- **Operator decisions (2026-12-08):** Installs = Android **new users** (Play "Daily User Installs") + iPhone
  **first-time downloads**; Android TV is its **own number, not in the total**; history filled (Play from Oct 2025,
  Apple ~1 year).
- **Why the period is shifted:** the stores report late (Play ~4 days, Apple ~1 day). Summing the selected calendar
  days would show a half-empty, misleading number (Android missing for the newest days). So each period is the same
  NUMBER of days ending on the latest day BOTH stores have reported; the card's line says which days
  ("Android + iPhone · 27 Nov – 3 Dec"). "Today" = that latest complete day. A day that only one store has reported is
  never counted, and today's doc (if any) never is.
- **Read:** one REST runQuery on `eiflixinstalls` (`date >= India date − 40 days`, nested field mask
  `android.newusers`, `ios.firsttimedownloads`, `androidtv.newusers`), the same token pattern as the other reads. It
  is its own source (`installs`), so a failure only fails this card; Try again / Refresh re-read it.
- **Split:** Website "—" (no store), Android, iPhone, TV. The bar shows Android vs iPhone only (TV is not in the total).
- **Production:** the read needs a Firestore read rule on `eiflixinstalls` (operator adds it in the console; the hub
  emulator's rules are open, so the hub can't catch a missing rule).
- **Files:** `eiflix-kpi.engine.ts` (`installsKpi`, `istDay`, `formatDayRange`), `eiflix-kpi.data.ts`
  (`installsQuery`, `toInstallDay`, `readInstalls`), component + template (tile template, notes bullet). No new hooks.

## Round 7 (2026-12-08): an (i) panel on every card (operator)
- **Operator asks:** put the "is this new installs?" explanation in the Installs (i), and explanations on all cards.
- **Store definitions checked (Google / Apple docs, 2026-12-08):** Play "Daily User Installs" = Google's *user
  acquisitions*: installed while not having it on ANY device — a delete-everywhere-and-install-again COUNTS as a new
  user, a second device does not. Apple first-time downloads exclude re-downloads (same Apple ID again).
- **(i) panels:** the native `title` tooltip became a CSS-only panel (hover or keyboard focus; Esc blurs) with one
  line per fact, on the six number cards and Top videos (`CARD_INFO` in the component). `.kpi-sheet` lost
  `overflow:hidden` so the Top videos panel is not clipped (nothing paints into its corners).
- **Rejected + reverted the same day:** a smaller table inside the Installs card (Reinstalls = iPhone re-downloads,
  Updates, Uninstalls, Active devices; Android reinstalls "*" because Play has no such number). Operator: "revert it
  i dont want". The read, engine, template, CSS and tests are back to Round 6; don't re-add it unasked.
- **Hooks (new):** `ekd-info`, `ekd-info-text`. Hub EKD-06 checks 7 panels, focus opens, Esc closes.
