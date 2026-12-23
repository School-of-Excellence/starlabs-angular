# 2026-12-19 — Participant Video Ask usability: planning session

Plan: `specs/plans/2026-12-19-participant-videoask-usability.md`. Plan page (owner-only): https://claude.ai/artifact/D4wYxqvrzuveRjNCg9LQ2U
Nothing built; no app code changed.

## What was done
Read the "before and after" artifact (18 Dec), mapped every prototype feature onto the live code, and took the operator through it step by step. Approved: Step 1 Answers page, Step 2 Reviewing, Step 4 Templates. Dropped: Step 3 (not sent / reminders / record again), Step 5 (transcripts), Step 6 (Team view, phone, telemetry).

## Why the approved steps look the way they do
- **Date window, no indexes** — keeps the July rule (one field per query, journal 2026-07-26) and reuses the existing union code; the 200 cap was the only reason answers were unreachable.
- **Group by is a view, default Question** — answers carry no delivery-sequence id and no "set", so grouping is computed from fields they do carry; a group opened outside the window loads its remaining answers so it is never cut in half.
- **Reviewed = has a tag** — operator chose not to add a reviewed field; the old Tagged/Untagged split becomes To review/Reviewed.
- **Tags stay multi-tag** — operator call; avoids changing `participant metadata.profiletags`, which 9 screens read.
- **`videoaskdocid` on new tag log entries** — the log had no answer id, so View log could only be per participant.
- **Archive, not Delete** — the app opens templates by id (pending list, delivery step, queue stage, impact.dart), so deleting would break past answers and assignments; archiving also switches `active` off, which is all the live-event pick (home.dart:872) reads.
- **Retry button removed** — operator call; the conversion status label stays.

## Surprises
- `onDocDelete(doc)` in arena-video-ask-input shadows Firestore `doc()`: Delete removes the Storage file, then throws before `deleteDoc` → templates with dead question files exist today.
- The participant app writes a `participantvideoask` doc only after the upload finishes; opened/started/failed never reach Firestore (why Step 3 needed an app release).
- Repo `firestore.rules` is emulator-only (allow all); production rules are in the console, so "team-only notes" is not rule-enforced as far as the repo shows.

## Pending
- Build Step 1, then Step 2; Step 4 can run beside Step 2. e2e: `profiles` (participant-videoask) and `content` (arena-video-ask-input).
- Other template pickers still list archived templates (left out by choice).

---

## Build + validation (same day)

Steps 1, 2 and 4 built, uncommitted on `charan-release`. `ng build --configuration production` clean. Validated read-only in Chrome against **production** (`ng serve` = `fir-sample-aae4a`): no tag, archive, edit or note was saved.

### Revert guide (per screen)
| Screen | Files | Revert |
|---|---|---|
| Answers page + Step 2 | `src/app/participant-videoask/**` (component rewritten; new `va-model.ts`, `va-review-player/`, `va-notes/`, `va-tag-log/`, `va-participant-panel/`) | `git checkout -- src/app/participant-videoask/participant-videoask.component.*` and delete the new files/folders |
| Templates | `src/app/content/arena-video-ask-input/arena-video-ask-input.component.{ts,html,css}` | `git checkout --` those three |

### Why the build differs from the plan
- **Notes moved to a top-level collection `participantvideoask notes`** — the planned subcollection `participantvideoask/{id}/notes` was refused in production ("Missing or insufficient permissions"). The top-level collection is refused too: production rules allowlist collections, so **notes need a rule added in the Firebase console** before they work. Everything else on the page is unaffected.
- **Events listed once per answer** — the app writes a workshop answer with the same `workshopconfiguration` ref in both `workshopref` and `arenaevent`; the old page showed it twice.
- **Before/After match on "pre|before" and "post|after"** — production titles use both ("WH workshop Pre/Post", "Before/After B!G Impact", "SMP - Horizontal Before/After").
- **Player speed bound to the video** (`[defaultPlaybackRate]`) — a new video reset to 1×.
- **Templates: column sorting actually works now** — `MatSortModule` was never imported, so the headers were inert; answer counts load for all ~80 templates so Answers sorts across pages.
- **Tag checkbox kept on `(change)`** like before (cancel still leaves the box ticked until reload — existing behaviour, untouched on purpose).

### Checked in Chrome (read only)
786 answers / 27 question groups for 30 days; To review 684 (oldest 29 days) / Reviewed 102; group open loads older answers (+27 on one group); Participant + event stepper; participant panel incl. Before/After; View log (older entries section, names resolved); review player (oldest first, speed, Next, P key, Continue); Just watch (no tag boxes); participant filter → All time, Clear all → 30 days; tag, delivery sequence (90 rows, all in sequence) and workshop (22 rows) filters; templates tabs 6/74/0, counts, edit warning (cancelled), answers link → Answers page on that template.

### Not checked (writes or downloads)
Ticking tags (and `videoaskdocid` landing in the log), Archive/Restore, Edit save / file replace, adding a note (blocked by rules), Export CSV download.

### Pending before push
- Firestore rule for `participantvideoask notes` (console, operator).
- e2e: removed hooks still used by `profiles/participant-videoask-controls-addressable.spec.ts` (`pva-onsearch`, `pva-live`, `pva-queue`, `pva-workshop`, `pva-clearpill(-2)`, `pva-clearselectedtags`, `pva-type-to-search-3`); new prefixes `pvr`, `pvn`, `pvl`, `pvp`; templates `ava-btn-010` (Delete) gone, `ava-btn-017/018`, `ava-msel-019/020`, `ava-inp-021/022`, `ava-tabs`, `ava-answers` new.
- graphify not installed on this machine; graph not rebuilt.

## Design pass + notes on the answer (same day, later)

**What changed and why**
- **UI matched to the approved prototype** ("STARLABS · Participant Video Ask", Sunlit Glass, bt- tokens): operator said the build "is not looking as per the design" and "keep what you built but use the design". Logic is unchanged; only templates/CSS:
  - Answers: glass cards, To review / Reviewed counter buttons (press again = all), pill filters (bare `mat-select` styled as pills, × to clear, `panelWidth` 340–380px after "dropdowns width is very less"), table columns Participant · Video Ask Template · Event · Question and answer · Uploaded · Tags, tag chips + "+ Tag" checklist (still several tags per answer), Add note / View log links.
  - The question is always visible (operator: "it should not make me click and view the question"): a thumbnail in each row and the full image/video in the player's question box.
  - Player: question panel left, dark stage right, speed buttons; participant panel and templates page restyled the same way. Templates: "New Video Ask" opens the create form (it used to sit above the table), search + Active/Inactive/Archived as a segmented control.
  - Fonts: Figtree + Bricolage Grotesque link added to `src/index.html`.
- **Opens ungrouped** (operator: "initially many data is getting loaded… keep it ungrouped"): `DEFAULT_GROUP_BY = 'none'`, "No grouping" first in the list.
- **Team notes on the answer doc** (operator choice): `participantvideoask/{id}.notes` = array of `{notes, addedby, date}` via `arrayUnion`, read with `docData`. Replaces the refused `participantvideoask notes` collection. Participants' app downloads the field with the answer but never shows it.
- **Local test config**: `angular.json` got a `starlabs-test` build/serve configuration (uses the gitignored `environment.starlabs-test.ts`; launch.json `ng-serve-starlabs-test` on 4360). Do not commit it unless the operator wants it.

**Revert guide (this pass)**: participant-videoask.component.{html,css} and the four va-* folders' html/css carry the design; arena-video-ask-input.component.{html,css} for templates; va-notes.component.ts for notes storage; va-model.ts for the default grouping.

**Checks**: production build passes. Viewed read-only in Chrome on 4200 (production): table, + Tag menu, Participant + event stepping, Review player with question visible, participant panel, templates page.

**Open**
- Write checks in starlabs-test (tags + log answer id, Archive/Restore, Edit save, notes, Export) need a starlabs-test sign-in on localhost:4360.
- New hooks: pva-status-toreview/-reviewed, pva-clear-*, pva-expand, pva-addtag, pva-tagremove, ava-new, ava-create, ava-tab-*; e2e specs still to update before any push.

## Before/after removed

Operator: "remove this before and after thing". The participant panel's Before and after comparison is gone (it matched on title words across all of a person's events, so it could pair unrelated events). The panel now lists answers by event only. The Pre/Post label on rows and templates (also read from the title) stays, as in the design.

## First load = 200, tags always visible

- **Batched loading** (operator: "initially load only 200 videos, as per pagination don't load all at once"). The default view (no filter, or date only) queries `uploaded` range + `orderBy('uploaded')` + `limit(200)`; one field, so no composite index. `getCountFromServer` gives the total for the paginator ("200 of 803 loaded"). Paging past the loaded rows calls `loadMore()` (`startAfter(lastDoc)`, next 200). Changing Newest/Oldest first reloads, because the order decides which 200 come first. Filtered views (participant, event, template, sequence) still load whole: they are small, and ordering them by `uploaded` would need composite indexes. Grouped or status/tag-filtered views show "Load 200 more" and cover the loaded answers only (counts, Review one by one, Export too). With no date window, `orderBy('uploaded')` skips any answer without an `uploaded` field.
- **Tags always visible** (operator: "dont make another click to open the tags"): the "+ Tag" menu is gone; all six tags are chips in every row, ticked ones coloured; one click adds or removes (same confirm and three writes as before). Hooks `pva-addtag` / `pva-tagremove` removed; `pva-updatevideoask` is now the chip button.
- Checked read-only on 4200 (production): first load 200 of 803; page 9 shows 201–225 of 803 with 400 loaded. Production build passes.

## Pre/Post labels removed; repeats are not duplicates

- **Pre/Post labels removed** from answer rows and the templates table (operator: "remove the Pre/Post labels too"). They were guessed from title words, the same weak rule as the removed Before/after comparison. `stage()` helpers and `.stage` styles deleted.
- **Every answer is its own step** (operator, Alok B S case: the same Winning Heart question answered on 18 and 19 Dec, "dont feel it is duplicate and show the newest"). `stackAnswers` no longer keeps only the newest per question: Participant + event rows step through all answers, question order first, then upload time, labelled "Answer k of n". The "N tries, newest shown" note and hook `pva-stack-tries` are gone.
- Checked read-only on 4200 (production): Alok B S · Winning Heart shows Answer 1 of 2 (18 Dec) and Answer 2 of 2 (19 Dec). Production build passes.

## Live updates

Operator: "i need the screen to be live updation, so even the filters is on, check that happens smoothly".

- `load()` now starts `onSnapshot` listeners instead of one-off `getDocs`: one per query for filtered views (merged, residual filters applied), one for the batched default view whose `limit` grows by 200 on paging (replaces `startAfter`). A load sequence number drops callbacks from listeners of an older filter set; listeners stop on every filter change and on destroy.
- **Smooth**: snapshot data is merged INTO the existing row object (`rowCache` + `upsert`), so the player, participant panel and notes holding a row see the change, and `trackBy docid` keeps rows (and playing videos) in place. Rebuilds are debounced (60 ms) and keep the page the person is on. Arrived/changed rows get a 6 s yellow highlight (`freshIds`); a green "Live" marker shows in the count line. The total for the paginator is re-counted (`getCountFromServer`, 1.5 s debounce) when answers arrive or go.
- **Bug found while checking**: a bigger limit's first snapshot comes from the local cache with only the already-loaded 200, which flipped "has more" off and clamped the page (page 9 landed on 8). Cache-first snapshots of a grown listener are now skipped, `hasMore` only changes on server snapshots, and `onPage` restores the page asked for.
- Not live: older answers pulled in by opening a group ("+N older") are a one-off read.
- Checked read-only on 4200 (production): default view Live, 200 of 809 → total moved to 810 on its own; page 9 = 201–225 with 400 loaded; a real change by someone else arrived after 24 s and highlighted on page 1 with the page unchanged; with the Winning Heart live-event filter (118 answers, one listener) a real change arrived after 6 s and highlighted. No console errors. Production build passes.

## Tagged = green with ×

Operator: "when i tagged, show it in green and show a X button to make it untag". Every ticked tag is now green (the per-tag red/blue tones and `tagTone()` are gone) with an × that removes it; untagged tags stay plain chips that add on click. Same in the review player; the participant panel's tag chips are green too. Hooks: `pva-tagged` / `pva-untag` (table), `pvr-tagged` / `pvr-untag` (player); `pva-updatevideoask` / `pvr-tag` are now the untagged chips. Checked read-only on 4200: Reviewed view, 26 green chips each with an ×. Production build passes.

## Group by first letter; Sort on its own

- New grouping "Participant's first letter" (`letter`): key = first letter of the participant's name, A–Z, anything else under "Other (not A–Z)"; groups read A to Z regardless of the sort. Like every grouping it covers the loaded answers (the default view loads 200 at a time; "Load 200 more" sits under grouped views).
- Sort (Newest / Oldest first) moved out of the Group by block into its own labelled "Sort" control (operator: "this sorting should be separate").
- Multi-select = **pick letters to show** (operator's answer). With "Participant's first letter" chosen, a "Letters" pill appears next to Group by: A–Z plus Other, each with its number of answers (letters with none are greyed out); picking several shows only those letters, and the status counts, Review one by one and Export follow it. It is cleared when the grouping changes or on Clear filters, and counts as a filter. Hook `pva-letters` / `pva-clear-letters`. Checked read-only on 4200: A + D → 2 letters, 40 answers, To review 18 / Reviewed 22.

## Grouped headers, Watch and tag, player controls

- **Grouped views get their own columns** (operator: "when grouping the table columns headers is not changing"). Header = the grouping's name (e.g. "Question", "Participant's first letter") · Answers · To review · Reviewed · Latest upload · button. Each group row fills those columns (`groupStats`); an opened group (tinted) repeats the answer columns as a sub-header row above its answers. Participant + event and No grouping keep the answer columns.
- **Tag while watching** (operator: "when i click watch group i need to do the tagging also"): the group button is now "Watch and tag", and the player allows tagging in every mode (Just watch too), including the G key. Watch mode still auto-plays the next answer; Review one by one still walks the untagged queue.
- **Player usable** (operator: "the next and previous button to be easily accessible", screenshot: the full-size question image pushed tags and buttons below the fold): big Previous / Next buttons in a fixed bar under the video with "n / total" and the speeds; the question is a compact box (small image beside the text, click to enlarge) with the tags right below it, then notes, then event/upload details. Hooks: `pvr-prev` / `pvr-next` moved to the bar, `pvr-position-bar` new.
- Checked read-only on 4200: grouped by Question shows the new columns; Watch and tag on a 129-answer group opens with tags above the fold; Next → 2 / 129, Previous enabled. Production build passes.

## Participant names on group rows

Operator: "The group header row should also show the participant name". Each group row lists its participants under the group name, A to Z, the first 4 as links that open the participant panel, then "+N more" (`GROUP_PEOPLE_SHOWN`). Skipped when grouping by Participant (the name is the group). Hook `pva-group-people`. Checked read-only on 4200 (letters): A → "Abdul Hakkim, Abinami Ganesan, Aditi Gopinath, Aditi Kothari, +17 more". Production build passes.

## Player left panel, calmer

Operator: "in the dialog, everything in the left is looking clumsy, make it look free". The side panel is 380px with more padding and four clear parts: a header (position in blue, name large, event and upload time as quiet lines), then QUESTION, TAGS (View log on the right of its heading) and TEAM NOTES as sections with small uppercase headings and hairline dividers; keyboard hints sit at the bottom. The question box lost its blue fill; tags are larger chips with more space; notes use a 2-line box with the "participants never see it" note as its placeholder and the Add note button on the right. Checked read-only on 4200. Production build passes.

## Group numbers from getCountFromServer

Operator: "use getCountFromServer for the group numbers, and wherever possible … as the screen is live, so fetching so much data will cost more". Chosen: **all-time** counts (no index changes).

- **Probe (production, read-only counts through the app's own Firestore connection):** one field works; two equality-style filters merge without an index (`arenaevent ==` + `videoaskid ==`, `videoaskid ==` + `tags array-contains-any`); anything plus the `uploaded` window fails with "needs index". So per-group counts cannot follow the date window without composite indexes; the operator picked all time over adding ~7 indexes.
- **How:** for Question, Participant, Participant + event, Event, Delivery sequence and Tag, each group on the current page gets Answers = count(group field), Reviewed = count(group field + tags array-contains-any the 6 tags), To review = the difference (Tag groups: 1 query, all reviewed). Delivery sequences use `videoaskid in` chunks (30 for answers, 5 for reviewed: 5 × 6 tags = Firestore's 30-combination limit). One picked event / participant / template is added as an equality filter. Headers read "· all time". Groups the server cannot count ("No event") show loaded numbers marked "loaded".
- **Not server-counted:** Participant's first letter (would need every participant id in `in` lists: ~1,224 count queries for one page with 5,336 participants), Recording date (needs the window), Event type, New/existing user, Conversion. They keep counting loaded answers. The top To review / Reviewed buttons stay on loaded answers too (a reviewed count inside the window needs an index); the paginator total was already a server count.
- **Cost:** at most 2 count queries per visible group (≤ 50 per page). The groups listed still come from the loaded answers.
- **Recount only what changed** (operator: "for previous the counts will not vary… for the current day and future it will change"): counts are cached per grouping + count filters (switching Event → Question → Event costs nothing the second time). A live change drops only the groups the changed answer was or is in (old row from `rowCache` before the merge, new row from the snapshot), in every cached grouping; the ones on screen are recounted 3 s later, in place, old numbers showing meanwhile. Tagging an answer yourself does the same (covers older answers outside the listener). A shown count older than 10 min is counted again, to catch changes the listener cannot see (someone tagging an old answer). Measured on 4200: Event first time 20 requests (10 countable groups), back to Event 0, one changed answer 2.
- Checked read-only on 4200: Event → Winning Heart 145 / 47 / 98, uP! Arena Apr–May 2025 1153 (1 loaded), "No event" 6 loaded; Question → After B!G Impact 9 (6 loaded); no console errors. Production build passes.

## Top To review / Reviewed from getCountFromServer (+ one index)

Operator: "use getCountFromServer for the To review and Reviewed counts too"; chose **one composite index** over all-time numbers.

- Probe (production, read-only): window total ✓ (853); reviewed all time ✓ (`tags array-contains-any` the 6 tags: 2,649 of 14,590); reviewed **in the window** ✗ needs index; `tags == []` only finds 26 answers because most untagged answers have no `tags` field, so To review must be total − reviewed.
- **Index added to `firestore.indexes.json`** (not deployed): `participantvideoask` · `tags` CONTAINS + `uploaded` ASCENDING. It breaks the "no composite indexes" rule on purpose, for this one count; the operator creates it in production.
- Batched default view: `refreshCount` now asks for the window total AND the window's reviewed count; To review = total − reviewed. Recounted (1.5 s debounce) on any live change, including a tag change. If the reviewed count fails (index not built yet) it warns once in the console and the buttons fall back to the loaded answers. Filtered views keep counting their loaded answers (they load every match, so that is exact and costs nothing extra). Tag or letter filters also use the loaded answers.
- "oldest N days" is hidden when the numbers come from the server and not everything is loaded (the loaded batch cannot tell the oldest). "Review N one by one" now shows the loaded queue it will actually walk (`reviewQueueCount`), with a tooltip when that is smaller than To review.
- Small gap: the window total is ordered by `uploaded`, so answers without an `uploaded` field are not in it, while the reviewed count has no order. All time showed 14,583 vs 14,590 documents (7 without `uploaded`), so To review can be a handful low.
- Checked read-only on 4200: Last 30 days → index missing, one warning, loaded counts (103 / 97); All time (no index needed) → 11,934 To review / 2,649 Reviewed from the server with 200 loaded. Production build passes.
- **Index created in production by the operator** (console link from the "needs index" error: `participantvideoask` · tags CONTAINS · uploaded ASC · __name__ ASC). Verified on 4200 the same day: Last 30 days (20 Nov – 19 Dec) → 867 answers, **102 Reviewed / 765 To review from the server**, no warning. Cross-checked once by reading all 867 answers in the window: 102 with a tag (all among the 6 tags), 765 without. Exact.

## User guide + Edit dialog colour fix

- **User guide** (operator: "user manual … with screenshots, simple … technical stuff not needed"): Claude Doc "Participant Video Ask: user guide" (https://claude.ai/artifact/4cJ8ZEdqUkDQT9pxK7EWjG), 10 sections, 12 screenshots taken on 4200 against production with participant names, dialog titles and answer videos blurred by an injected CSS rule (nothing saved). Opening the player for a screenshot saved a review position in that browser; it was cleared afterwards.
- **Bug found while taking screenshots:** the templates page's Edit dialog renders in an overlay outside `:host`, so the page's CSS variables were missing there: the **Update** button was white on white (invisible) and the "already answered" warning had no background. Fixed with `panelClass: 'ava-edit-panel'` and the variables set on `::ng-deep .ava-edit-panel`. Checked on 4200 (opened and cancelled, nothing saved). Production build passes.

## Round 2 (2026-12-21) — Slack list + Retry

Plan: specs/plans/2026-12-21-participant-videoask-round2.md. Branch feature/participant-videoask (uncommitted on top of 999c242a).

- **Retry back, as before** (operator: "we need the retry button same as before"): the old `requestRetry` (transaction writing only `hlsstatus: 'retry'`, button greyed until the videoAskHLS function finishes, one-doc watch, error line) under a not-converted / failed video in the row (`pva-retry`, `pva-retry-error`) and in the player's "no video" state (`pvr-retry`). It had been removed in round 1 when the operator said Retry was not required.
- **One video at a time**: a capture-phase `play` listener on the document pauses every other `<video>` (rows, question, panel, player). Only one row renders a `<video>` (`inlinePlaying`), so starting another row replaces it.
- **Play/Pause in the small player**: no native controls at 120×213; our own round Play/Pause (`pva-inline-toggle`, shown when paused or on hover), click-to-toggle, a seekable progress bar.
- **No replay on return**: paging and changing grouping stop the row video; returning shows the play button, nothing autoplays (the old screen kept every clicked video mounted with `autoplay`).
- **Two-step filter**: Type (Live Event · Queue Event · DFU Product · Workshop · App Action Pending) → the list of that type only (`pva-etype`, `pva-event`). A type alone does not switch Date to All time; inside a date range it loads that range whole and filters the type in memory; for All time it queries the type's field `!= null`. App Action Pending = answers linked to nothing; it cannot be queried, so it always uses a date range (All time becomes Last 90 days). Live Event = `arenaevent` pointing at `event collection` (workshop answers carry the workshop in `arenaevent` too).
- **Queue → Stage** and **DFU product → Video Ask** (`pva-series`, replaces the old Delivery sequence pill). Queue stages from `stageproperty` (actiontype videoask). DFU series from the product's delivery activities: a series is a run of Video Ask steps between other activities, named from its question titles without the number, label casing when it agrees. **Data finding:** CTD's "1st Cycle" option labels its three *Pre* steps "CTD Post Video Ask" (Next Cycle labels them correctly), so labels cannot be trusted; titles are. Result for CTD: Pre = questions 01–03, Post = 01–04.
- **Series rows**: Group by "Participant + series" = one row per participant per series, questions in the series order, Next + auto-next when a row video ends. If a question sat in two series (not the case for CTD after the fix), answers are assigned by time: rounds more than 3 days apart move to the next series. Series rows count from loaded answers (complete once a product or queue is picked). Template column shows the series and "Question k of n".
- **Conversion failed card** (`pva-failed`): all-time server count of `hlsstatus == 'failed'` (one field, no index), refreshed on load, on live changes (5 s debounce) and when a Retry finishes; click lists every failed conversion (all time; other filters apply) with Retry and a "Back to all answers" bar. 8b (recorded, not received) parked: the app writes the answer only after the upload.
- Checked read-only on 4200 (production): queue B!G Apprentice Cohort → stages Video Log (4) / Video Ask (1); CTD → CTD Pre Video Ask (49 answers) / CTD Post Video Ask (29), Pre filter + series rows step 1→2→3; App Action Pending → 13 answers in 30 days, all unlinked, no second pill; playing a second row leaves one video; Play/Pause toggles; page change stops it, nothing plays on return; failed card 27 = 27 rows, all failed, 25 Retry buttons on page 1 (none clicked). Production build passes. No e2e (operator).

## Phone version (2026-12-21)

Plan: specs/plans/2026-12-21-participant-videoask-phone.md. Operator: no Desktop / Mobile switch, the page adapts by itself; templates page left as it is; one-tap Good to go with Undo; swipe = next participant.

- **Breakpoint**: `(max-width: 720px), (max-height: 480px) and (max-width: 1000px)` — narrow screens and phones held sideways; the same string is `PHONE_QUERY` for `isPhone()` (player choice, card taps, dialog sizes).
- **Page**: counters as small chips that wrap; Type + its list + Participant up front, everything else (Stage / Video Ask, Template, Tags, Date, Group by, Sort, Export, Clear) tagged `.adv` and folded under **More filters** (badge = how many are set). The table becomes one grid card per answer (who, series, event, question, date | answer thumbnail; tags full width); tapping a card or its thumbnail opens the full-screen player (series rows: that series, at that answer). Group rows become cards with labelled numbers; the sub-header is hidden. Review / Just watch fixed at the bottom. The filter card's grid column had grown to the counters' width and pushed the pills off screen: fixed with `grid-template-columns: minmax(0, 1fr)`.
- **Player on a phone** (same component, a phone template): video fills the screen; tap right / left = next / previous; swipe = next / previous participant; hold = pause; progress bar, play/pause, speed; **Good to go** in one tap (`updateVideoAsk(row, tag, skipConfirm)`), then the next answer, with **Undo** for 5 s; **Other tag** opens a sheet with the tags (same confirm as desktop), View log and team notes; tapping the question shows it big; the phone's Back closes the player (history entry pushed on open, popstate closes; closing normally pops it); "How to watch" hint once per browser (`va-phone-hint-seen`). Notes and tag log dialogs open full screen on a phone.
- **Bootstrap clash**: the app's global Bootstrap `.row` (flex + `> * { width: 100% }`) broke a player row and the participant panel's rows (stretched Watch all); renamed to `ph-row` / `pp-row`.
- Checked read-only on 4200 in a same-origin 390×844 frame (and 844×390, 1280×760): cards, no sideways scroll, More filters opens/closes, card tap → full-screen player 390×844 with the hint, tap right 1→2, tap left 2→1, swipe → next participant, Other tag sheet (6 tags, notes, View log), Back closes the player and stays on the page, group cards with labelled numbers, notes and log full screen; desktop unchanged (table rows, no More filters, desktop player). Good to go / Undo not pressed (would save a tag in production). The test's hint mark was cleared. Production build passes.

## 22 Dec: player fixes (Next, speed, loading)

- **Next did nothing in the big player.** The expand button on a row opened the player with that one answer only (`openWatch([row])`), so Next hit the end at once. It now calls `expand(row, group)` (the old `phonePlay`): a series row opens on its series, otherwise on the answers listed, at this answer. Auto-next at the end of a video already worked in Watch mode once there was a next answer.
- **Speed for the whole series.** `playerSpeed` lives on the page component and is shared by the big player (`speed` starts from it, `setSpeed` and the video's own menu via `onRate` write it back) and the small player (bound to `defaultPlaybackRate` / `playbackRate`, plus a `pva-inline-speed` chip). `defaultPlaybackRate` matters: loading a new src resets `playbackRate` to it.
- **Loading in the small player.** `inlineLoading` is set on Play and on `waiting`, cleared on `playing`, `error`, or `canplay` while paused (autoplay held back). It shows `pva-inline-loading` (spinner plus "Loading").
- Checked on 4200 against production (read-only): loading shows at once and clears in about 4 s; 1.5x set in the small player carries into the big player; Next goes 3 → 4 → 5 / 200 keeping the speed; auto-next 5 → 6 at 2x; a two-answer series opens at 1 / 2 and Next goes to 2 / 2.
- **Revert:** restore `openWatch([row])` on `pva-expand`, drop `playerSpeed`, `inlineLoading`, `onInlineReady`, `nextInlineSpeed`, the `.iload` / `.ispd` CSS and the player's `onRate`.

## 22 Dec: Question and answer column, side by side

- **Ask:** show the question and the answer next to each other at the same size, with the series arrows under both (not between them) so it is clear they move both, and make the pair feel like it moves when the question changes.
- **Layout:** `.qa` = title on top (`.qtext`: "Question N" when ungrouped, the title, Include older answers), then `.qpair` = `.qslide` (`.qside` Question 120×213 | `.ans` Answer 120×213, each with a small label) and under it `.step` (‹ · "Question k of n" + dots · ›) as wide as both tiles. The answer placeholders are 120×213 too, so nothing jumps on Play. Question images use `object-fit: contain`, so wide question images are no longer cropped. A missing question image shows a "No question video" box of the same size. The "Answer k of n" label went, because the bar says it.
- **Slide:** `.qslide` sits in `*ngFor="let at of [stackIndex]"`, so it is re-created when the question changes, and `slideDir[group.key]` (set in `stepStack`, cleared after 400 ms so a live redraw does not replay it) picks `.fwd` / `.back`: 48 px slide plus fade over 0.3 s. Off with prefers-reduced-motion.
- **Phone (same as the computer, operator 22 Dec):** the card is one column (who, template, event, question and answer, date, tags). The tiles are side by side at 136×242 with the bar under both, and the slide works there too. Tapping the answer tile still opens the full-screen player; the bar's buttons do not. Checked at 390 px with no overflow: tiles 136 wide at the same top, › goes 1 → 2 of 3 with the slide.
- Checked on 4200 (read-only): both tiles are 120×213 at the same top; the bar spans both; › goes 1 → 2 of 3 and changes question and answer together with the slide; ‹ slides back.
- **Revert:** restore the earlier `.c-qa` markup (question text and thumb on the left with `.step` under it, answer on the right), `.qa` as two columns, `.qthumb` 96×120 cover, `.media` 84×149, and drop `slideDir`.

## 23 Dec: phone player taps, loading, Open question, Previous / Next; Group by on the main bar

- **Ask (operator):** (1) loading indicator in the phone player, (2) an "Open question" button next to the Video Ask name, (3) tap middle = play / pause, tap left / right = back / forward, Previous / Next answer buttons under the video, (4) Group by, Type and Participant on the main filter bar (Group by was under More filters on a phone).
- **Loading:** `loading` on the player, true on `loadstart` / `waiting` and when `go()` moves to another answer, false on `playing`, `error`, or `canplay` while paused (`onCanPlay`). It shows `pvr-loading` (spinner + "Loading"); the paused ▶ hides while loading.
- **Open question:** the top strip is now `.qrow`: the Video Ask name (`pvr-vaname`, two lines max) with an `Open question` pill (`pvr-question`, same overlay as before).
- **Taps:** thirds of the stage: left = −5 s, middle = play / pause, right = +5 s, with a short "‹ −5 s" / "+5 s ›" flash (`pvr-seekflash`). Swipe = next / previous participant is kept. **Hold-to-pause was removed:** with the middle tap pausing, a slow tap would have paused and resumed at once. 5 s matches the computer's ← → keys.
- **Previous / Next:** the control row is now `‹ Previous` · play · speed · `Next ›` (`pvr-prev` / `pvr-next`, the same `go(±1)` as the computer). The answer counter stays at the top.
- **Hint:** text updated, and the key became `va-phone-hint-seen-2` so everyone sees the new taps once.
- **Filters:** the Group by block lost `.adv` (now `.grouppick`) and no longer counts toward the More filters badge. Sort, Stage, Template, Tags, Date and Export stay under More filters. The computer layout is unchanged (it never folded anything).
- Checked read-only on 4200 against production in a 390×844 frame: Group by, Type and Participant visible, Sort hidden, no sideways scroll; Just watch → hint shows the new taps; loading shows then clears at readyState 4; middle tap pauses and plays; right +5.1 s, left −5 s, flash clears; Previous 33 → 32, Next 32 → 33; Open question shows the question image and closes on tap. One answer (32 / 200) stayed on Loading for over 9 s with no data from Publitio: the spinner was right to stay.
- **Revert:** in the player html restore the `.qq` question button, the old `.ph-row` (play, position, speed) and the old hint text; in the ts restore `HINT_KEY = 'va-phone-hint-seen'`, the hold timer and the left/right = previous/next answer in `onUp`, and drop `loading`, `onCanPlay`, `seekFlash`, `tapSeek`; drop the `.ph-loading`, `.ph-seek`, `.qrow`, `.nav` CSS. For the filters put `adv` back on the Group by block and `+ (this.groupBy !== 'none' ? 1 : 0)` back in `advancedCount()`.

## 23 Dec: Group by after the filters

- **Ask (operator):** place Group by where it reads as the step after filtering: pick the filters, then group what they found.
- **Change:** the Group by block (`.grouppick`, with the letters picker and Open all / Close all) moved from the top bar (beside Sort) into the filter row, after the last filter, labelled **Then group by**. On the computer it sits after Date with a divider, before Clear filters; Sort and Export stay top right. On a phone, flex `order` puts it after **More filters** (and after the extra filters More filters opens), with the answer count last.
- Checked read-only on 4200: computer row = Type, Participant, Template, Tags, Date | Then group by, Clear filters, count; phone (390 px) = Type, Participant (y 201), More filters (247), Then group by (291), count (337); with More filters open, Template / Tags / Date come before Then group by (473); no sideways scroll.
- **Revert:** move the `.grouppick` block back into `.barrow` before `.sortpick`, label "Group by", and drop the `.grouppick` / `.frow .count` `order` rules.
