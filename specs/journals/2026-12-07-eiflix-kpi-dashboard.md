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

## Round 6 (2026-12-09): redesign request — mockup, awaiting sign-off (no app code yet)
- **Operator asks:**
  - remove Top cities ("we will do this later, remind me"), saved as a reminder;
  - redesign the whole screen: "very congested", e.g. Avg watch time per user, so the UX needs fixing;
  - add a **custom date range** after Today / Last 7 / Last 30, limited to **3 months back to today**.
- **Mockup:** `2026-12-09-eiflix-kpi-redesign/mockup.html` (plain HTML/CSS).
  - **Six tiles:** Sign-ups, Installs, First video within 24 h, Avg watch time per user, Completion, Day-7 retention.
    Each shows one number and one line of context (plus a thin platform bar on the two counts).
  - **Every Website | Android | iPhone | TV split moves into one "By platform" table:** rows are the measures, columns
    Total + the four platforms, with a small second line (users / plays / n of m). The "phone not known" note becomes
    the table's footnote.
  - **Top videos:** the platform split becomes a thin stacked bar (exact hours on hover).
  - **"How these are counted":** collapsed.
  - **Custom range popover:** From / To fields, quick picks (Last 14 days, This month, Last month, Last 3 months), the
    earliest allowed day stated, and an error when the start is before 3 months ago; when applied, the button shows
    the dates.
- **Data plan for the custom range:** reads stay 30 days on open. A range older than that reads only the missing days
  the first time (cached), and only the cards waiting for them show Loading. A full 3 months is roughly three times
  the 30-day reads.
- **2026-12-09: the operator rejected this mockup** ("i want more UI"); it is superseded by Round 8 (the richer
  `mockup-approved.html`, approved and built).

## Round 8 (2026-12-09): rich redesign + custom range — built
- **Approved mockup:** `2026-12-09-eiflix-kpi-redesign/mockup-approved.html` (+ `.png`). The operator asked for the
  full build with no questions ("complete the entire dont ask anything in between"). Built uncommitted on
  `nanda-development`; the operator commits.
- **Layout (as the mockup):**
  - header: eyebrow, title, a date line ("3 Dec – 9 Dec 2026 · India time"), segmented Today | Last 7 days |
    Last 30 days | Custom range, "Updated HH:mm" + Refresh;
  - row 1: a dark navy **Sign-ups hero** (big number, "new accounts", Website / Android / iPhone legend, TV only
    when > 0, area chart with the peak marked) + **Installs** (big number, the store-lag line, stacked daily bars
    Android green / iPhone gold, "TV n · not in total" chip);
  - row 2: **Avg watch time** (one bar per platform with "N min / N users", the phone-not-known line) and three
    **ring cards** (First video within 24 h, Video completion with median, Day-7 retention): % in the ring, one
    context line, platform chips;
  - **Top videos:** gold rank badges for the top 3, coloured gradient play tiles (no thumbnail reads), a
    platform-segmented watch-time bar (widths relative to the #1 video), mini completion rings;
  - "How these are counted" is a collapsed `<details>` with the same list.
  - **Top cities is removed everywhere** (template, hooks; it was never in CARD_INFO or the notes). Reminder stays
    in PROGRESS: build it later, once sign-ups capture a city.
  - The mockup's yellow banner and its "Card states" strip are not in the app; the real loading / empty / failed
    states are restyled to match (skeletons, an empty ring with "—", red message + Try again).
- **Decisions recorded (made by the orchestrating task, not asked):**
  1. **Allowed span:** from the same calendar day 3 months before today in India (9 Dec → 9 Sep; a missing day
     clamps to the month's last day, 31 May → 28/29 Feb) to today. Inclusive India days. A range ending today runs
     to the read moment, like the presets; a past range ends at 23:59:59.999 IST of its last day.
  2. **Calendar:** two months, Monday first; first click = From, second = To (swapped when earlier). Days outside the
     span are disabled (struck through), today has a gold dot, months step only inside the span. It opens on the
     From month (Last month → Nov | Dec). From / To are native `<input type="date">` with min/max, kept in sync.
     Only a start before the earliest day gets a sentence ("Pick a start on or after 9 Sep 2026."); a day after
     today or From after To only disables Apply. Quick picks fill the draft; Apply applies. After Apply the button
     shows "1 Nov – 30 Nov" and the date line "1 Nov – 30 Nov 2026".
  3. **Every card keeps its meaning, generalised:** periods are `'today' | '7d' | '30d' | {from,to}`;
     `periodRange` / `periodDays` handle both. Retention's cohort is still the range shifted back 7 days. Installs:
     the same number of days ending on the last day both stores reported — **except** a custom range that ends on
     or before that day, which is used exactly (`installsWindow`). The line says the days, plus ", to the latest
     day both reported" only when the window was shifted. Presets' numbers are byte-identical (every existing engine and read
     test passes unchanged; a custom range equal to a preset gives the same `Range`).
  4. **Charts:** hand-rolled inline SVG (`eiflix-kpi.charts.ts`), no library. Sign-ups: Today = India hours up to
     now, otherwise one point per day; ≤ 8 axis labels ("Thu 3" for ≤ 8 points, else "3 Nov"); peak tagged; dots
     only up to 31 points. Installs: one stacked bar per day of the installs window. 0 / 1 / all-zero / 92-point
     series give finite paths (unit-tested). SVGs scale uniformly (`height:auto`), so text never stretches.
  5. **Reads:** opening reads exactly what it did before (base windows: watches/logins 30 days, sign-ups 37,
     installs 40). A custom range that needs older days reads only the gap `[need, oldest in memory or in flight)`
     as a chunk (`missingSpan`), once; memory counts as covered only through finished adjacent chunks
     (`contiguousFrom`). Only cards whose sources wait for a chunk show Loading (`coverageState`); a failed chunk
     fails only those cards and Try again re-reads it. Refresh bumps a generation counter, so a chunk that lands
     after a newer read is dropped. The furthest read: watches / logins from the earliest day, sign-ups 7 days more
     (the cohort), installs from the shifted window's first day. Watch and login rows are cut at the period's floor
     (`readNeeds`), so a preset never changes because older days happen to be in memory.
  6. **Wording:** existing labels and CARD_INFO texts kept. New words only where the mockup has them (Custom range,
     Quick picks + the four picks, From, To, Cancel, Apply, "Earliest … · latest today", the error line, "new
     accounts", "not in total"). Lines rephrased to the mockup's: completion "of N plays reached 90% · median M",
     retention "n of m who joined <cohort days> came back on days 7–13", avg "across N active users (watched at
     least one video)". "1 users" → "1 user".
  7. **Big numbers** use Playfair Display 600 (as the mockup) with `lining-nums tabular-nums`, so Round 4's
     old-style-digit problem does not come back.
- **Hooks:** every existing `ekd-*` kept with its meaning, except `ekd-card-cities` (removed). New:
  `ekd-period-custom`, `ekd-range-line`, `ekd-range-pop`, `ekd-range-quick-14d/-month/-lastmonth/-3m`,
  `ekd-range-from`, `ekd-range-to`, `ekd-range-apply`, `ekd-range-cancel`, `ekd-range-error`, `ekd-range-earliest`,
  `ekd-cal-prev`, `ekd-cal-next`, `ekd-cal-month`, `ekd-cal-day`, `ekd-signups-chart`, `ekd-signups-peak`,
  `ekd-installs-chart`, `ekd-ring`, `ekd-watch-bar`, `ekd-top-rank`, `ekd-top-thumb`, `ekd-top-ring`,
  `ekd-notes-toggle`.
- **Hub impact (not changed here; the hub is outside this task):** EKD-01 asserts `ekd-card-cities` "Coming soon"
  and sign-ups `ekd-what` contains "today" (now it reads "new accounts"); the split assertions expect all four
  platforms per card, but ring chips / watch bars / the legend now show only platforms with data, Installs no longer
  has a Website "—" cell, avg-watch values read "26 min" + "217 users" (no " · "), and EKD-06's exact Installs line
  is now "Play Store + App Store · <days>, to the latest day both reported". Top videos' split text is kept in a
  screen-reader span inside `ekd-top-split`. The new hooks need hub coverage before the readiness gate passes.
- **Files:** `eiflix-kpi.engine.ts` (custom periods, `periodDays`, `istDayStart`, `daysBetween`, `addDays`,
  `readNeeds`, `installsWindow` / `installsNeed` / `installsDaily`, `formatDayLong`, `formatRangeTitle`), new
  `eiflix-kpi.range.ts` (span, checks, quick picks, calendar), new `eiflix-kpi.charts.ts` (series + SVG geometry),
  `eiflix-kpi.data.ts` (bounded `installsQuery(from, to?)`, chunk helpers), component `.ts/.html/.css` rebuilt.
- **Tests:** unit 55/55 (new `eiflix-kpi.range.unit.spec.ts`, `eiflix-kpi.charts.unit.spec.ts`, custom-range blocks
  in the engine and data specs). `ng build --configuration development` OK (the 3 CSS warnings are in Journey files).
- **Visual check without a server:** a temporary Karma spec rendered the real component (fake rows, global
  Bootstrap/Material styles) and dumped HTML + styles; static screenshots at 1440 / 1280 / 1024 showed no
  horizontal scroll and the mockup layout. The spec was deleted. Snapshots: `2026-12-09-eiflix-kpi-redesign/
  built-render-1440.png`, `built-render-range-popover.png`, `built-render-range-error.png`. No emulator or
  production run in this round; the live reads (incl. older-day chunks) are unverified against real data.
- **Known look:** "Avg watch time per user" wraps to two lines ("… per / user (i)") at ≤ 1440; the mockup fits it on
  one line only because its cards were slightly wider. The (i) stays attached to "user".
- **Review fixes (2026-12-09, after a two-lens review; still uncommitted):**
  - **Reads (supersedes decision 5's single-frontier gap):** memory is now a list of separate spans per collection
    (the base read is the first, reaching up to now). Each period uses a span `[from, to)` (`readSpans`): sign-ups
    from 7 days before its start to its end, watches from its start to 7 days after its end (the cohort's last
    comeback day; first video's 24 h lies inside), app logins from its start to now (a phone is the LATEST app
    sign-in, so those stay continuous). Only the uncovered parts are read (`missingSpans`); `coverageState` checks
    the same span. An old short range (9–15 Sep) now reads 9–22 Sep of watches instead of 9 Sep–10 Nov. Presets
    unchanged (their spans lie inside the base read). `frontier` / `contiguousFrom` / `missingSpan` removed.
  - **No sideways scroll at 1024:** with 2 columns (641–1240) the right-hand ring cards open their (i) panel to
    the left (hidden panels still count toward overflow).
  - **Calendar keyboard:** the two month views are tracked by position, so Previous / Next keep focus; at the edge
    of the span focus moves to the other arrow. Roving tabindex on the day grid (one Tab stop: the focused day,
    else From, else the first pickable day); arrows, Home / End (week), Page Up / Down (month) move within the span
    and step months; today has `aria-current="date"`. A day outside the span typed into a field is shown struck,
    never as selected (no `aria-selected` + `aria-disabled` together).
  - **Popover:** focus leaving it (Tab) closes it like an outside click; while it is open only Custom range is
    highlighted in the segmented control (the preset's highlight comes back on Cancel). At ≤ 900 it hangs from the
    header's right edge with `max-width: 100%`, so it never runs off-screen before the header wraps.
  - **Charts drawn at their real width:** a ResizeObserver (browser only) sizes each viewBox to the card's content
    width (`areaBoxFor` / `barBoxFor`), so axis text is 11 px at every width; Sign-ups 200 px tall, Installs 140 px
    (the mockup's heights). Installs labels use "21 Sep" when the window is longer than 8 days.
  - **Small fixes:** Top videos' (i) moved out of the `<h2>` (heading name is just "Top videos"); 20 px gap above
    "How these are counted"; segmented watch-time bars shrink so the last (smallest) segment is never clipped;
    avg-watch `ekd-split-value` has a screen-reader " · " so its text is "26 min · 217 users" again ("1 user"
    singular stays); calendar / field modifiers renamed `kpi-in`, `kpi-from`, `kpi-to`, `kpi-band`, `kpi-off`,
    `kpi-today`, `kpi-bad`.
  - **Hub (passed on, not changed here):** delete EKD-01's `ekd-card-cities` line; Sign-ups `ekd-what` = "new
    accounts" (period in `ekd-range-line`); expect no split cell for platforms without data; avg-watch oracle
    "N min · M user(s)"; Installs has no Website cell; EKD-06 line suffix; new hooks need EKD-08+ coverage.
  - Tests: unit 57/57 (span reads, `readSpans`, chart boxes); `ng build --configuration development` OK.
- **Hub e2e (2026-12-09):** `starlabs-e2e-tests/workshops/eiflix-kpi-dashboard.spec.ts` updated (uncommitted in the
  hub; the operator commits). EKD-01..07 adjusted only where the DOM legitimately changed (no Top cities anywhere;
  Sign-ups `ekd-what` = "new accounts" + `ekd-range-line`; no chip for a platform without data; avg-watch
  "N min · M user(s)"; Installs: no Website cell, TV chip "not in total", the new store-lag line). New: EKD-08 charts
  (sign-up points read back from the SVG = the oracle's buckets, Last 7 days and Today; installs bar titles add up
  to the card; no NaN / no sideways scroll at 1440, 1280, 1024), EKD-09 rings / avg bars / Top videos rows / folded
  notes, EKD-10 quick picks + Last month = oracle, EKD-11 calendar (two clicks + swap, disabled days, the earliest-day
  error, Esc / Cancel / outside click keep the period and return focus), EKD-12 an older range (70–60 days back,
  seeded) reads exactly the missing spans per collection and nothing the second time, EKD-13 switching to Last 7
  days while the older watch read is held shows its own numbers at once and the late read never overwrites them.
  - **Result:** 13/13 green twice in a row on the hub emulator (app served with `--configuration emulator` on
    :4300, scratch wrapper config; :4200 untouched). Run 1 lost EKD-11 to a spec race (stepping months while
    reading `isEnabled`); fixed in the spec.
  - **App fix from the screenshots:** a 0% ring (and the empty-state ring) drew a dot at 12 o'clock (round line
    cap on a zero-length arc). The arc is now hidden at 0 (`isZeroRing`); EKD-09 asserts it. Unit 57/57 and the dev
    build re-run after the fix.
  - **Readiness:** `readiness.cjs --base origin/development --head HEAD` → MATCHED; with the KPI files passed
    explicitly (`--files`) → MATCHED (26 new hooks, all referenced literally).
  - Screenshots from the run (scratchpad, not kept in the repo): full page at 1440, the popover open, 1024 wide.
    They match the approved mockup; no overlap, clipping or NaN. Cleanup checked: :4300 server and the emulator
    (node + java) stopped, CF `functions/package.json` main back to `index.js`, CF tree clean.
  - **Pushed (2026-12-09):** hub `a1ff64c` on `main` (operator: "only push e2e tests", so no re-run). Checks
    before the push: `--list` parses 13 cases, readiness MATCHED (with the KPI files passed too), and the 65
    `ekd-*` hooks on the screen equal the 65 the spec references. The CI gate will report the new hooks as
    "not landed" until the app's KPI files reach `development`.
- **Sign-ups hover (2026-12-09, operator ask):** hovering a point on the Sign-ups curve shows "<axis label> · <count>"
  (e.g. "Tue 8 · 1"; Today: "14:00 · 2") in a white pill above the point, with a dashed guide and the dot highlighted;
  leaving the chart hides it. One invisible full-height strip per point (`ekd-signups-hit`, drawn last so nothing
  swallows the pointer) — works for 92-day ranges too, where the small dots are not drawn. The peak's tag steps aside
  only when the hover pill would cover it (`tagsOverlap`). Hover resets on a period change and when the chart leaves the
  page during Refresh. Geometry in `areaGeometry` (`hits`, `hovers`, `tagWidth`). Unit 58/58; hub EKD-08 hovers every
  Last-7-days point and the latest Today hour (`ekd-signups-hover`); hub file 13/13 on the emulator; readiness MATCHED.
- **Installs for a custom range keeps its start (2026-12-09, operator ask):** 9 Sep – 9 Dec used to show 4 Sep – 4 Dec
  (same length, slid back to the stores' latest day). Now a custom range keeps its own start and stops on the latest
  day both stores reported → 9 Sep – 4 Dec ("…, to the latest day both reported"); a custom range wholly after that
  day → "No store numbers yet." Presets unchanged. `installsWindow` (engine) + unit tests; the (i) text and the notes
  got one sentence ("A custom range keeps its start day and stops on that last day."). Hub: `installsOracle` follows,
  EKD-10 applies a 14-day range ending today (every card = oracle) and today alone (no store numbers yet).
- **Top videos bar hover (2026-12-09, operator ask):** hovering a piece of the watch-time bar shows
  "● <platform> · <time>" (e.g. "Website · 56 h") in a white pill above that piece (`ekd-top-tip`, CSS :hover only;
  native `title` removed). The bar lost `overflow:hidden` (ends rounded on the first / last piece instead) and each
  piece got a 7px taller invisible hit area (::before). Hub EKD-09 hovers every piece of the #1 row: colour class,
  "<platform> · <time>" = the oracle, one label at a time, hidden on leave. Hub file 13/13 on the emulator.

- **Peak tag e2e (2026-12-10):** EKD-14 (hovering the peak day hides its count tag; clear days leave it) and EKD-15
  (Last 30 days, a seeded neighbour whose pill covers the peak's tag + a negative control just below). Written and
  statically reviewed, NOT run (operator: "dont run"). Hub pushed `690c82a` with EKD-08..10.

## Round 9 (2026-12-16): five additions from marketing's page — built (uncommitted; the operator commits)
- **Operator:** gave marketing's mock page (`index.html`) and asked what is missing here. From the list: "go ahead with
  those five, skip paid users for now". Plan addendum of the same date has the list and what was left out.
- **Why each one is the way it is:**
  - **Share that signed up sits on the Installs card, not on Sign-ups** (marketing's page has it under Sign-ups). The
    stores report late, so the installs cover other days than the Sign-ups card; the two numbers are only comparable on
    the installs window's days, and that card names them. Marketing's version divides ALL sign-ups by installs; ours
    takes app accounts only, because about 93% of sign-ups come from the website, which has no install.
    It compares two counts, not the same people, so it can pass 100%; it is not capped, the (i) says so.
  - **Change needs whole days on both sides.** A day one store has not reported would look like a fall. The cloud
    function writes an explicit 0 when Apple has no report for a settled day, so a blank really means "not reported".
    No earlier installs at all → no line (there is no % of zero).
  - **Neither line can delay or fail the card** (load-time rule): `extraNeeds` names the days only they use, read like
    any older days; until those are in, the line is not there. What is read on open is unchanged. Last 30 days reads one
    small extra span of store days (the 30 before).
  - **Length = the median of the plays' recorded lengths**, so one odd play cannot change it. No recorded length → none.
  - **Average watched = how far a play got** (the same capped ratio as the median), averaged over plays. It is the last
    position, not time watched, so jumping ahead counts; the (i) says so.
  - **n/a only when the period is today alone** (the preset, or a custom range of just today): its people signed up 7 days
    ago and have only just reached day 7. It does not wait for any read. A custom range of the last 2–6 days still
    shows a number that reads low for the same reason; left as it is, not asked for.
- **Hooks (new):** `ekd-installs-change`, `ekd-installs-rate`, `ekd-top-length`; `ekd-extra` now also on Video completion.
- **Hub:** EKD-16 (change + share against the oracle; a rise, one day, a fall, and no line over days with gaps), EKD-17
  (held sign-ups / failed older store days never touch the card), EKD-18 (n/a, average, lengths). EKD-06 and EKD-12
  follow the new seed days and the one extra read.
- **Review (two independent readers) found one real bug, fixed:** the read of the earlier store days is made only for the
  change line, but when it failed it stayed on record as "failed". A later period that needed those same days then
  showed "could not be loaded" without ever trying (e.g. Last 30 days with a network blip, then 1–30 Nov). Now a failed
  read that the current cards do not wait for is forgotten, so the next period reads those days itself. EKD-17 was
  extended first and failed on the old code, then passed.
- **The same review found weak tests, tightened:** the "n/a" check also matched the (i) text, so it could never fail (new
  hook `ekd-none` on the ring's own text); "no change line" was checked before the read that could produce a wrong one
  had landed; two cases would have failed just after midnight India time.
- **Verified:** unit 66/66; types clean; hub on the emulator **EKD-01..18 18/18** (EKD-14 and 15 ran for the first time);
  readiness green, 2,151 selectors present; looked at 1440, 1280 and 1024 wide.

## Round 10 (2026-12-16): Free → Paid conversion and Master Class purchases — built (uncommitted; the operator commits)
- **Operator:** "for paid … there is a eiflixoperationsdashboard in that we have new users to paid so that is the Free →
  Paid Conversion and … we have Master Class Purchase also .. so include this also as a separate card". This replaces
  "skip paid users for now" of round 9.
- **Why each one is the way it is:**
  - **Same rules as the operations dashboard, not new ones.** Paid = a new user marked as moved, on the day of the move;
    Master Class = a captured payment, on the day of the payment, an unreadable amount counting as ₹0. Two screens with
    two definitions of "paid" would be worse than no card.
  - **Conversion = moved to paid in the period ÷ sign-ups in the same period**, marketing's own formula (61 ÷ 1,789 =
    3.4%). Two counts, not the same people: someone who joined months ago and moved this week counts this week, so it can
    pass 100% and has no value without sign-ups. The card always shows both counts; the (i) says it.
  - **The operations 7D / 30D buttons count one day more** (today plus the 7 / 30 days before) than Last 7 / Last 30 days
    here. Neither screen was changed; the (i) of both cards says so. The same dates give the same numbers.
  - **The ₹ total keeps its paise**, as on the operations card. `formatRupees` rounds to whole rupees; not used here.
  - **Free → Paid waits for (and fails with) Sign-ups too**, because the % needs it. Master Class depends on nothing else.
  - **Both are read by day with one date filter**, the mark / status checked afterwards, so no extra index is needed. On
    open: the same 30 days as watches. An older range reads only its own days.
  - Left out: names and lists (totals only here), the Watson amount of New Users to Paid, the "N new users" count.
- **Hooks (new):** `ekd-card-paid`, `ekd-card-masterclass`; the rest are the shared `ekd-*` ones.
- **Hub:** EKD-19 (Free → Paid), EKD-20 (Master Class), EKD-21 (opens BOTH dashboards for the same 7 days: same people, same
  payments, same ₹). EKD-05, 06, 12 follow. Negative controls: dated but not marked, marked but not dated, a failed
  payment of ₹9,00,000, a captured one 35 days back.
- **Review (two independent readers), three small findings, all fixed:** the ₹ total was rounded (the oracle rounded too,
  so no test could see it; a payment with paise was added first and EKD-20 and 21 failed on the old code); the Master Class
  (i) did not mention the one-day difference; on phones the (i) panels ran off the right edge (the older ring cards too;
  now the panel spans its card, EKD-20 checks both new cards at 375 wide).
- **Surprise: the Mac nearly ran out of memory** and a run was stopped: a whole-app type check was running next to the
  emulator, the preview, the operator's own app and an Android build. The preview already type-checks each save, so the
  separate check is not needed while it runs. The last runs had a guard that stops them when free memory gets low.
- **Emulator stop:** interrupt the node process on 4400 and WAIT. The Firestore process was stopped too early, which left
  the functions hanging for a while and `index.emulator.js` in place until it finished. Always look at the entry file last.
- **Verified:** unit 73/73; hub on the emulator EKD-01..21 all pass on the final code (3 + 18, two runs); readiness green,
  2,153 selectors present; looked at 1440 and 1024 wide. NOT checked: production data (gcloud login expired).
- **Label on the split (same day, operator ask):** seeing "Website 3" on the live card, the operator asked how it came about.
  Nothing on the card said the split is where the paid users had SIGNED UP, not where they paid. The row now starts with
  "Where they signed up:" (`ekd-split-label`, only when somebody moved; on phones on its own line). `expectPaid` checks it.
  EKD-05, 08, 19, 20 pass on the emulator. Seen on the new phone screenshot, NOT touched: Top videos at 375 wide squeezes the
  video names to two letters a line.
- **Top videos on narrow screens (same day, operator: "go ahead with the phone fix"):** the table kept a 760px minimum, so
  its fixed columns left the name no room (two letters a line) and pushed Viewers, Plays and Completion off the screen. Up
  to 900px wide each video is now a block: rank, picture and name; watch time and bar; "3 viewers · 3 plays · 33.3%
  completed" ("completion —" without a figure).
  - **900, not 640:** an upright tablet (768) broke the names the same way. Laptops (above 900) keep the table unchanged.
  - **Same markup, CSS only.** The words after the numbers come from `data-unit` through CSS, so the numbers' own text, the
    hooks and the laptop view are untouched. The time before the bar has one width, so the bars of all rows compare.
  - **(i) panels:** closed, the Sign-ups, Installs and Top videos ones still stretched the page to 480 on a phone. The
    rule of round 10 now covers every card.
  - **NOT ours, left alone:** the app's own top bar is wider than a phone, so the window can still slide sideways (576 at 375).
  - EKD-22 was written first and failed on the old layout (every word broken). EKD-02, 06, 08, 09, 18, 20, 22 pass; the other
    cases were not re-run for this change. EKD-08 failed once: `src/index.html` loads a Material theme from unpkg.com with
    no version, and that request failed. The app already bundles its own copy; a separate task was suggested.
