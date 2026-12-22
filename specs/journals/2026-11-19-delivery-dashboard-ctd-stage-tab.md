# 2026-11-19 — Delivery dashboard: CTD D&I (Appointment) stage tab + stage logic tooltips

## Revert guide

| Entry | State | Scope | Files | Revert |
|---|---|---|---|---|
| CTD tab + tooltips | committed `fb978277` (pushed) | `/delivery-dashboard` → Stages section | `src/app/Journey Onboarding/delivery-dashboard-clone/delivery-dashboard-clone.component.{ts,html,css}` | `git checkout -- "src/app/Journey Onboarding/delivery-dashboard-clone/"` (once committed: `git revert <hash>`) |

| Stages search + month columns (EI Starter Pack / EI Solution) | committed `fb978277` (pushed) | `/delivery-dashboard` → Stages | same three files | same command. These edits sit in the same files as the CTD entry, so reverting one by itself means hand-editing: drop `matchesStageSearch` / `getStageScheduledCards` / `tentativeStartMonthBucket`, the month buckets, and the re-indexed `updateFilteredCards` sources |

| CTD full sequence + 1st / Next Cycle toggle, Overview tooltips (multi-line), Add-on count, full-name dropdowns | committed with this entry (see `git log -- "src/app/Journey Onboarding/delivery-dashboard-clone"`) | `/delivery-dashboard` → Stages (CTD), Products Overview, every dropdown | the three component files + `src/styles.css` (`.dd-logic-tip`, `.dd-full-options`) | `git revert <that commit>` — the two `src/styles.css` rules are scoped to `dd-` classes, nothing else uses them |

| Delivered all cycles + discontinued, Total without initiated, Stuck from last booked appt at 7 days, Weekly cancelled, "Why not here?" dialog | uncommitted | `/delivery-dashboard` → funnel Delivered / Done, Products Overview chips, Needs attention, Stuck table, Weekly Report, header button | the three component files | `git checkout -- "src/app/Journey Onboarding/delivery-dashboard-clone/"` while uncommitted; afterwards `git revert <hash>`. Plan: `specs/plans/2026-11-19-delivery-dashboard-delivered-total-stuck-whynot.md` |

| Latest record: open cycle beats completed; Weekly Report Ongoing Days | uncommitted | `/delivery-dashboard` → every "latest record" view (Overall / Eligible / Yet to Start / Ready to Start / Init / Started / Ongoing), Weekly Report | `delivery-dashboard-clone.component.ts` | `git checkout -- "src/app/Journey Onboarding/delivery-dashboard-clone/delivery-dashboard-clone.component.ts"` while uncommitted; afterwards `git revert <hash>` |

| WiSH scenarios: ongoing parallel product blocks Eligible + Awaiting; Overall counts any not-started cycle | uncommitted | `/delivery-dashboard` → Products Overview (Overall / Eligible / Not Eligible / Purchased / Bonus / Add-on / This & Next Month), Awaiting Initiation, "Why not here?" | `delivery-dashboard-clone.component.ts` | `git checkout -- "src/app/Journey Onboarding/delivery-dashboard-clone/delivery-dashboard-clone.component.ts"` while uncommitted; afterwards `git revert <hash>` |

| CTD Pre / Post Video Ask stages | uncommitted | `/delivery-dashboard` → Stages → CTD D&I (Appointment), both cycles | `delivery-dashboard-clone.component.ts` | `git checkout -- "src/app/Journey Onboarding/delivery-dashboard-clone/delivery-dashboard-clone.component.ts"` while uncommitted; afterwards `git revert <hash>` |

| VideoAsk card ticks + delivery status, "not uploaded" marker, Diagnostics Waiting from the delivery sequence, Stages card restyle + scrolling | uncommitted | `/delivery-dashboard` → Stages (all products' cards; CTD VideoAsk columns and Diagnostics Waiting) | the three component files | `git checkout -- "src/app/Journey Onboarding/delivery-dashboard-clone/"` while uncommitted; afterwards `git revert <hash>`. The card styles are two appended blocks at the end of the CSS ("Stages board cards — final layer", "compact pass", "Stages board scrolling") — delete them to restore the old look |

| Locked / Defaulted financial status → Not Eligible | uncommitted | `/delivery-dashboard` → Product Overview (Eligible / Not Eligible / Purchased / Bonus / Add-on / This & Next Month), "Why not here?" | `delivery-dashboard-clone.component.ts` | `git checkout -- "src/app/Journey Onboarding/delivery-dashboard-clone/delivery-dashboard-clone.component.ts"` while uncommitted; afterwards `git revert <hash>` — or drop the `isFinanceLockedOrDefaulted` term from the overview `isEligible` |

| Participant Submissions dialog (click a Stages card) | uncommitted | `/delivery-dashboard` → Stages (every product) | the three component files | `git checkout -- "src/app/Journey Onboarding/delivery-dashboard-clone/"` while uncommitted; afterwards `git revert <hash>`. Self-contained: `openSubmissions` / `viewSubmissionForm` / `formatWhen` + the `ddc-subm-*` modal + `(click)` on four card templates + the "Participant submissions dialog" CSS block |

| Participant notes saved permanently (Participants tab: Stuck / Awaiting / Ready / Not consuming) | uncommitted | `/delivery-dashboard` → Participants → Notes / Resolution column + add-note dialog | `delivery-dashboard-clone.component.ts` | `git checkout -- "src/app/Journey Onboarding/delivery-dashboard-clone/delivery-dashboard-clone.component.ts"` while uncommitted; afterwards `git revert <hash>`. Notes already written stay in participant metadata (append-only) |

| CTD Pre / Post Video Ask placement from the delivery sequence | uncommitted | `/delivery-dashboard` → Stages → CTD D&I (Appointment) | `delivery-dashboard-clone.component.ts` | `git checkout -- "src/app/Journey Onboarding/delivery-dashboard-clone/delivery-dashboard-clone.component.ts"` while uncommitted; afterwards `git revert <hash>` — or swap `ctdVaProgress` back to `ctdVideoAnswersFor` at the two `ctdFurthestStep` calls |

Self-contained: no other screen depends on it. The `ctdStageType()` alias fold sits in shared stage helpers, but it only rewrites two CTD type names, so other products are unaffected and reverting it alone is safe.

## What changed

- New Stages chip **CTD D&I (Appointment)** (hook `ddc-btn-ctd-appt`). Columns: Total Eligible → Diagnostics → Implementation → Review → Completion.
- Stage mapping: Diagnostics = `CTD Diagnostics`; Implementation = `CTD Implementation` + `CTD Implementation Appointment`; Review = `CTD Review` + `CTD Review/Validation` (via `ctdStageType()`).
- Tooltips: a column-header tip per CTD column (`stageColTips`), and a tip on every stat chip for all products (badge, Completed, Cancelled, All, Scheduled, Waiting), via `stageStatTip()`. Same style as the existing `logicTip` (above, 250 ms delay).
- Empty-state hint now reads "Choose a product above".
- **Tooltip rewrite (operator feedback, same day):** the first draft described the UI ("number of cards this column holds") instead of the rule. Every tip now follows the `logicTip` voice: *Label — who is counted (status / field), which window, one row per what.* The column badge reuses the column-title rule. "Selected month" became "this calendar month", because the board has no month picker: `selectedMonth` is always the current month. Stage-column titles also note that the cards follow the All / Scheduled / Waiting tab, which explains why the Diagnostics badge reads 0 while 29 Waiting cards show.

## Why

- **Exact product, not the merged CTD card** (operator decision): the page merges four CTD products into one "CTD Diagnostics & Implementation" card. The tab uses only `CTD Diagnostics & Implementation (Appointment)` (`products/5rveXecc26pY8JOUGT8k`), so the 1,420 queue enrolments don't swamp it.
- **Source is the `appointments` collection**, the same as the other tabs. A production read-only probe (2026-11-18) found no CTD sessions anywhere else: there are no participation requests, and the queue tokens these participants hold belong to the queue product.
- An ongoing participant with attended appointments but **no CTD stage appointment** goes to Total Eligible, not into a silent drop (the other products drop them).

## Findings to keep in mind

- The board will be sparse. This product has 103 enrolments (13 initiated/ongoing/completed, 42 with no status, 48 cancelled) but only 2 linked appointments ever. Four went ongoing on 13–18 Nov 2026 and haven't booked yet.
- **"Cancelled" stat is always 0 for every product**: `filterAppointmentsByType('all')` queries `cancelled == false`, so `stage.cancelled` is never filled. The tooltip says so. This is a pre-existing bug and has not been fixed.
- **EI Solution latent bug**: `filterProductData` pushes to `productData.eiCustomSolutions.onBoarded`, but the key is `onBoarding`. A participant whose furthest attended is the EI Welcome Call throws, and the try/catch then swallows the whole EI Solution board refresh. This is pre-existing and has not been fixed.
- Total Eligible counts no-status products when the minimum is paid. If that inflates the CTD count, narrow it to `initiated` for CTD only.

## CTD stages: full delivery sequence + 1st / Next Cycle toggle (operator, same day)

The first cut showed only the appointments. The operator supplied the real sequence, in two versions:

- **1st Cycle:** CTD Aspiration Form → ATC Understanding Validation → My Evolution Wishlist → CTD – Impact Valuation Activity (forms) → CTD Diagnostics → CTD Implementation → CTD Implementation → CTD Review (appointments).
- **Next Cycle:** the same, with **My Pocket ATC** as the third form.

How it's built:
- A toggle (`ddc-ctd-cycle-first` / `ddc-ctd-cycle-next`) picks the version. Each enrolment's version comes from `participantsproduct.deliverytype`: "1st Cycle" or empty = 1st Cycle; anything else = Next Cycle. **Verified in production:** `productToDeliverySequence` for this product has exactly two options, "1st Cycle" and "Next Cycle", with this stage order (its third-form labels read "Self ATC" / "Self ATC Next Cycle", but the forms themselves are My Evolution Wishlist / My Pocket ATC). Enrolments today: 102 are 1st Cycle or empty, 2 are Next Cycle.
- Columns: Total Eligible, the 4 forms, Diagnostics, Implementation 1, Implementation 2, Review, Completion.
- Each enrolment sits at its **furthest done step**. Forms count once submitted; they come from `formsByClient` via `FilterReportData`, exactly like Critical Support's Pre/Post forms. Appointments count once attended. Form names are matched ignoring case, spacing and dash style, because "CTD – Impact Valuation Activity" uses an en dash. **Verified:** `delivery forms` and the 18 `formsByClient` submissions (database `firestore-forms`) use exactly these names.
- `buildCtdStageData()`: appointment columns use only this product's enrolments on the selected cycle, because CTD appointment types are shared with the CTD queue, Platinum and Diagnostics (Appointment) products. Implementation is split per enrolment by start time: the first one loaded this month is Implementation 1, later ones are Implementation 2.
- CTD Waiting: "booked" means a scheduled appointment in *that* column. The generic "any appointment of the type" test would hide everyone waiting for their 2nd Implementation.
- `filterAppointmentsForStage` was split into filter + `bucketStageAppointments()` so CTD can reuse the bucketing.

- **Forms kept apart from appointments** (`loadedForms` / `loadedAppointments`). The live appointments feed used to replace `allAppointments` with appointments only, which dropped every submitted form (Critical Support's form columns too) until the forms feed fired again. The forms feed appended instead of replacing, which duplicated forms on each refresh. Both feeds now rebuild the merged list from the two halves.
- Expected 1st Cycle board from production (19 Nov): the 5 ongoing enrolments sit at Aspiration Form 1, ATC Understanding Validation 2 and Impact Valuation Activity 2, with no CTD appointments this month. Next Cycle has 2 enrolments, both not started.

Known limit: appointments only load for the current month, so an Implementation from a previous month isn't seen. A second Implementation this month then counts as Implementation 1. Forms are not month-limited.

## Product Overview tooltips: Eligible / Overall / Not Eligible / Purchased / Bonus + clearer funnel tips (operator, same day)

- New `logicTip` keys `eligible`, `total` (the "Overall" chip), `notEligible`, `purchased` and `bonus`, wired onto the Eligible hero and the four chips.
- Rewrote `yetToStart`, `init`, `started`, `ongoing`, `done` and `delivered` as bullet lists. Each one now says outright whether the **date filter is USED or NOT used**, and which date it reads.
- Tips render multi-line through `matTooltipClass="dd-logic-tip"` plus a global rule in `src/styles.css` (`white-space: pre-line`, 380px max width). It has to be global because the tooltip overlay sits outside the component.
- Rules surfaced while writing them (from code, not changed):
  - `isDateInRange()` returns true when the date is missing, so a record with no initiated / ongoing / completed date is counted in Init / Started / Done whatever period is picked. The tips say so.
  - The Overview counts ignore the customer / finance / parallel filters; those only filter the participants table.
  - There was no Add-on count on screen: `addonsPackageIds` (package "Addons") was loaded, but `groupedAddons` was never filled. Fixed below.
- Revert: same three files plus the `.dd-logic-tip` block at the end of `src/styles.css`.
- **Add-on chip added (operator said yes).** Eligible products whose package is "Addons" (`addonsPackageLookup`) now fill `groupedAddons`. The chips are disjoint: **Eligible = Purchased + Bonus + Add-on**, so **Purchased no longer includes add-on packages and drops by that amount**. Added: the Add-on chip in the Overview row (`ddc-chip-addon`) and in the card chip row (`ddc-btn-addon`), an "Add-on" header tag, the modal type `addons` (title plus status select), the `logicTip.addons` tooltip, and Purchased / Bonus / Eligible tips updated to the 3-way sum. The chip grid widened from 4 to 5 columns through overrides at the end of the component CSS. Production (19 Nov): one "Addons" package, 296 not-started enrolments on it (e.g. WiSH D&I 12, CTD Live Event 109, which is hidden).

## Dropdowns show full names + screen check (operator, same day)

- **Products filter was 220px wide**, so 17 of 24 names ended in "…". It now has `panelWidth=""`, which lets the list grow to its longest option (483px for "A&H Custom Motherhood Excellence Solution for Wife"). Every dashboard `mat-select` now carries `panelClass="dd-full-options"`, and a global rule in `src/styles.css` caps the list at min(520px, 92vw) and wraps a longer name onto a second line instead of cutting it. Verified: 0 of 24 Products options clipped.
- **Chip column widened** from 2.2fr to 2.7fr so the 5 participant chips fit (58px each at 1440px wide). Below about 700px wide the whole row is cramped anyway; it already was with 4 chips.
- **Checked in the browser pane (signed in), 19 Nov:**
  - all 11 product rows add up (Eligible = Purchased + Bonus + Add-on; Overall = Eligible + Not Eligible)
  - the multi-line tooltips render
  - CTD 1st Cycle = Aspiration Form 1, ATC Understanding Validation 2, Impact Valuation Activity 2, Total Eligible 24, which matches production
  - EI Starter Pack / EI Solution columns still line up
- **Load order:** the CTD board first shows 29 / 0 / 0 / 0, then fills in about 7 seconds once `formsByClient` arrives, and stays stable afterwards. That's expected: forms load after the first pick of a product.

## Stages search + month columns (EI team report, same day)

- **Search reached only some columns.** `updateFilteredCards` filtered `filteredCardsMap` (the badges and legacy columns), but stage columns render `stage.all` and `getNotScheduledCards()` directly. Fix: `matchesStageSearch()` is applied in `getStageScheduledCards()` (template now uses it instead of `stage.all`), `getNotScheduledCards()` and `getScheduledOnboardingCards()`. The export calls `getNotScheduledCards(key, false)`, so it stays unfiltered.
- **Month columns were shifted.** EI Starter Pack has 10 columns but the data was wired by position to 7 lists, so Next Month showed Diagnostics, Diagnostics showed Celebration Call, and the last three columns were empty (verified live). `handleMonthCategory` was never called. Fix: the sources are re-indexed 1:1 with the column lists; Past / This / Next Month hold not-started products bucketed by `participantsproduct.tentativestart` (written by journey planning, `journeyplan.component.ts:518`), by calendar month from today. **They stay in Total Eligible as well** (a view, not a move), so Onboarding's Waiting pool is unchanged. EI Solution gains This Month / Next Month. `filteredCardsMap` is now cleared on each refresh so leftover indexes from a wider product don't linger.
- **EI Solution `onBoarded` typo fixed** (it pushed to an undefined key, the catch swallowed the error, and the whole EI Solution board refresh was lost). One word; this was needed for the EI Solution stage board to fill reliably.
- Month-column tooltips were added in the same `logicTip` voice.
- The participant investigation (21 names, the reason for each) went to the operator as a PNG; it isn't in the repo. Root causes, briefly: newer open cycle replaces the completed one; period filter; discontinued customers are never loaded; "EI Solutions for Health" is not on the EI card; Integration Mode is excluded; parallel-product rule; an undated new cycle loses the "latest record" pick to an old completed one; Total counts "initiated".

## Delivered / Total / Stuck / Weekly / "Why not here?" (EI team asks, same day)

- **Delivered = every completed cycle, discontinued included.** The products listener now also keeps `completedRecordsRaw` (status completed, any customer status) and feeds it to `funnelData.completed` only. Total / Eligible / Stages / Stuck / Weekly still read `allMatchedProductsRaw` (Active / Non active, no cancelled / shifted). Why separate: discontinued customers must count as delivered but must never re-enter "to start" lists.
- **Undated completions.** 206 latest records have no completion date and the old rule counts them in every period — that is why Last 30 days already read ~220. The records this change adds (older cycles, discontinued) count undated only under All time, otherwise they swelled Last 30 days to 296. Last 30 days now 231; All time 2,593. The 206 undated latest records are a team decision (pending).
- **Total excludes initiated.** Overview pool (Overall / Eligible / Not Eligible / Purchased / Bonus / Add-on / This & Next Month) = latest record with no status. The Stages board keeps its own `groupedStagePool` (no status OR initiated) because Onboarding's Waiting list is built from initiated products. Checked: every card still has Overall = Eligible + Not Eligible and Eligible = Purchased + Bonus + Add-on; 0 initiated in Overall.
- **Stuck** counts from the latest non-cancelled appointment that has started, attended or not (was latest attended); column renamed LAST BOOKED APPT, status Attended / Not attended. `STUCK_DAYS` 15 → 7, label "stuck >7d". Live: 42 stuck, all ≥ 8 days, none booked ahead.
- **Decision (operator, 2026-11-23): cancelled appointments stay out of "last booked".** Raised by Disha Shah (Critical Support): her 4 Nov appointment is `cancelled = true`, "Cancelled By Client", recorded 5 Nov (after the slot), so the row shows 30 Oct · Attended · 21 days. Counting cancelled bookings (→ 4 Nov · 16 days) was offered and declined. Don't change this without asking.
- **Weekly Report** no longer filters `cancelled == false`; cancelled appointments show as Cancelled (filter option added). Specialist names still come from non-cancelled appointments only. EI Custom Solutions: 433 cancelled rows.
- **"Why not here?"** header button. Membership ✓/✗ is read from the live lists (grouped*, funnelData, cohorts, stuck cache), so it can't disagree with the screen; the reason re-checks the rule. When the rule passes but the list hasn't got them, it says the dashboard is still loading (found when the dialog was opened mid-load and gave wrong reasons). Search collapses spaces — metadata names carry double spaces ("Karan  Sawhney").
- Verified at All time: all 13 names the EI team expected in Delivered now appear (Tejal Sanghvi under the EI Solutions for Health card); Ashok Pillai and Jude Anthony Assey are out of Overall.
- Dialog height: `.dd-why` has `min-height: min(640px, 86vh)` and the name list up to `min(460px, 60vh)` — the list of 10 matches was clipped inside the short empty dialog while typing (operator).
- Products shown as `mat-expansion-panel`s (`MatExpansionModule` added to the component imports), header badge "In N of 15 sections" or ✓ In / ✗ Not in for a chosen section; one panel opens by default when only one shows. Product filter (`whyProduct`) lists the participant's products. Header needed `flex: 1 1 auto` on the title — Material's default `flex-basis: 0` split it 50/50 with the badge and wrapped the name (operator).
- Product status chip on each panel header + Status filter (`whyStatus`, options = the statuses this participant's products have). Status = the latest record the dashboard uses; when nothing of that product is loaded (cancelled / shifted / discontinued), the most recent record of any status. Product, Status and Section filters combine (operator).
- Product / Status / Section are multi-select (empty = all; trigger shows "<first> +N"); header badge = ✓/✗ for one section, "In k of n selected" for several. Compact layout: 36px fields, filters in one sticky row (`flex-wrap: nowrap`), dialog `min-height: min(760px, 88vh)`, body scrolls under the filters. Checked at 1440 and 1024 wide (operator).
- New hooks to register before push: `ddc-why-status`, `ddc-btn-whynot`, `ddc-why-overlay`, `ddc-why-dialog`, `ddc-why-close`, `ddc-why-name`, `ddc-why-match`, `ddc-why-section`, `ddc-why-product`, `ddc-why-panel`.

## Ready to Start for multi-cycle participants + Weekly "Ongoing Days" (operator, 2026-11-23)

- **Cause:** the latest-record pick compared only initiated / ongoing / completed dates. A new cycle that hasn't started has none of them, so the old completed cycle always won and the participant could never be Yet to Start / Ready to Start. Seen on WiSH: Praveena Dorathi (spelled "Dorathi" in metadata) and Sherry Sethi — both Active, finance Regular, no parallel product.
- **Fix:** in `applyDateFilter`, an open cycle (no status / initiated / ongoing) beats a completed one; dates decide only between records of the same kind. Delivered is unaffected (it counts every completed cycle from `completedRecordsRaw`).
- **Reach (live, 23 Nov):** 99 participant-products switched to their open cycle — 84 no status (now in Overall / Eligible / Not Eligible), 14 ongoing (now in Ongoing; the completed cycle had hidden them), 1 initiated. 17 participants entered Ready to Start, including both names. Overall = Eligible + Not Eligible still holds on every card; Delivered unchanged (231, Last 30 days).
- **Risk to watch:** a stale never-started duplicate record now outranks a later completed cycle. Sherry Sethi has two such no-status WiSH records. The "Why not here?" dialog shows the cycle count in its summary.
- **Weekly Report "Ongoing Days":** calendar days from Initiation Date to the appointment date, next to Appointment Date & Time, in the table and export. 30 WiSH rows are negative (appointment dated before initiation) — shown as-is.

## WiSH scenarios: parallel products + multi-cycle in the overview (EI/WiSH team, 2026-11-25)

Team list of 16 WiSH participants, three groups: (A) another product ongoing — Akhilandeshwari, Harrleenn, Jacky, Naga Suresh, Rajashree, Sameer, Shashank, Sunil, Preethi; (B) another WiSH cycle ongoing — Karpagambigai, Sanjeev, Sriram, Anand; (C) same as B in Integration Mode — Aishwarya, Shera, Swaroopa.

- **Overall** no longer comes from the latest record: one per participant per product when ANY cycle has no status (prefers the latest record when it is that cycle). Why: with one cycle ongoing and a new one not started, the ongoing cycle is "latest" and the new one vanished from the overview (B, C).
- **Eligible** additionally needs no ongoing parallel product; the rest of Overall is **Not Eligible** (operator chose this over leaving A unbucketed, so Overall = Eligible + Not Eligible holds).
- **Awaiting Initiation** excludes the same ongoing parallel products.
- **`ongoingParallelFor(profile, product)`**: other ids in metadata `activeproduct` (catches non-delivery products — Preethi's Expanding Horizon Consultation is only there), **ignoring names starting "Winning Heart"** (operator: a programme, not a delivery — many participants carry it), plus another cycle on the same card with status "ongoing". Ready to Start keeps its own `getParallelProduct` (unchanged, still counts Winning Heart) and the Stages pool is unchanged — both by decision.
- Verified live: all 16 land as asked (A: Total + Not Eligible, out of Eligible / Awaiting; B, C: Total + Not Eligible, out of Awaiting). Identities hold on every card. Totals now: Overall 741, Eligible 435, Not Eligible 306, Awaiting 475 (23 Nov: 728 / 458 / — / 503).

## CTD Pre / Post Video Ask stages (operator, 2026-11-27)

- **What changed upstream:** the CTD D&I (Appointment) `productToDeliverySequence` (prod, updated 25 Nov) gained `arenavideoask` steps in both cycles — 3 before CTD Diagnostics (titles "CTD Pre video ask – 01…03") and 4 after CTD Review ("CTD Post video ask – 01…04"). The 1st Cycle labels the first three "CTD Post Video Ask" — a config label slip; same ids as the Next Cycle's "Pre". A "Test" option also exists (videoasks + a form, no appointments).
- **Columns:** Pre Video Ask after Impact Valuation Activity, Post Video Ask after Review (12 columns). Furthest step order: forms → Pre Video Ask → Diagnostics → Implementation 1 / 2 → Review → Post Video Ask. A VideoAsk step is reached once ANY of its VideoAsks is answered.
- **Why read the ids from the sequence:** Pre = arenavideoask steps before the first `appointmenttype` step, Post = after the last; the "Test" option has no appointments and is skipped. Swapping a VideoAsk in the config needs no code change. The field is `deliveryoptions[].deliverysequence[].activity` (first build read `.sequence` and found nothing; an empty read is no longer cached).
- **Answers:** `participantvideoask` where `videoaskid in [...]` (7 ids, one query), keyed by `participantproductid`; answers without one fall back to the participant (`p:<profileid>`).
- **Bug found while checking:** an ongoing enrolment with no form or appointment went straight to Total Eligible before the furthest-step check, so a VideoAsk-only answer was ignored. CTD now runs the step check there too.
- **Diagnostics Waiting** draws from `readyForDiagnostics` = Impact Valuation + Pre Video Ask, because enrolments from before 25 Nov never reach Pre Video Ask.
- **Verified live (27 Nov):** 1st Cycle — Pre Video Ask 2 (Sameena Shaikh, Prakash Reddy), Post 0; Next Cycle — Pre 1 (Ragavendhiran S (Test), on the "Test" option, which the cycle toggle counts as Next Cycle), Post 1 (Nandakumar M). Matches a read-only count from production. Diagnostics Waiting 6 (4 + 2).
- **Cards show each VideoAsk (operator, 2026-12-01).** Columns stay single; every card in Pre / Post Video Ask lists the column's VideoAsks in sequence order (arenavideoask `title`): ✓ when answered (`participantvideoask`), plus that step's **delivery status** from `participantdeliverysequence/<profile>.products[enrolment].delivery[]` (status), matched through `deliverables/<sequenceref>.deliveryref` → arenavideoask. "Not in sequence" = the enrolment's delivery sequence has no such step. Header "VideoAsks k / n answered". Loaded only for those cards (`loadCtdVideoAskStatus`).
- **What it surfaces (prod, 1 Dec):** answers and delivery status don't always agree — Khushbu Agarwal answered 1 of 3 Pre VideoAsks yet all 3 steps read "completed"; Nandakumar M answered 3 of 4 Post VideoAsks while all 4 steps read "not started". The board shows both as they are; it doesn't reconcile them.

## VideoAsk cards, "not uploaded", Diagnostics Waiting, Stages card restyle (operator, 2026-12-01)

- **"Recorded, not uploaded" (⚠).** In breakthroughs-flutter `arenaVideoAsk.dart`, recording a VideoAsk in a delivery sequence marks the step "completed" and writes a placeholder `participantvideoask` {participantproductid, deliverableid, productref} straight away; the background upload fills in videoaskid / file later. If it never finishes, the step reads Completed with no answer. Khushbu Agarwal: Pre 02 / 03 placeholders created 29 Nov 06:19 / 06:22 UTC, same minute the steps went completed. The card now shows ⚠ for a placeholder on that step's deliverable, and the header adds "· n not uploaded". App fix belongs to the Flutter team (complete the step after upload — the old `completeAfterUpload` did that).
- **Diagnostics Waiting from each enrolment's delivery sequence.** Nitish Nischal (Pre VideoAsk 01 "ready") was listed as waiting for Diagnostics because the pool was Impact Valuation + Pre Video Ask. Now: Impact Valuation cards only if their sequence has no Pre VideoAsk step (pre-25-Nov enrolments); Pre Video Ask cards only once every Pre VideoAsk step is completed. Live: 1st Cycle Waiting = Khushbu, Sameena, Prakash; the four at Impact Valuation (all Pre 01 "ready") are out.
- **Root bug found on the way:** CTD cards in a form / appointment column are `{...enrolment, ...form}`, so the form's `docid` replaced the enrolment's — every enrolment lookup on those cards missed (Nitish's card carried form id `i4hu…`, his enrolment is `rkWL…`). Cards now carry `enrolmentid`; `ctdEnrolmentId()` is used by the VideoAsk status / answers and Diagnostics Waiting.
- **Stages cards restyle (all products).** A final CSS layer for `.flow-section .column .col-body .card` — older layers (~line 9785 and ~14540) left 0 card padding and a 34px right pad on the name row; status pills had `min-width: 130px`. Now 9×11px padding, 7px between cards, initials avatar (CSS, no `profile_data` read per card — the shared avatar component would read one per card), pill-sized status tags, hairline-separated detail block. Empty date lines are hidden (Waiting cards with no form date; Total Eligible with no tentative start).
- **Scrolling.** The board scrolled vertically as well as each column, and each col-body was a fixed 540px inside a 720px `overflow: hidden` column, so under the taller Completed / Cancelled + tabs header the last cards were clipped and unreachable. Board now scrolls sideways only; columns are 680px flex columns whose card list fills the rest and scrolls on its own (`overscroll-behavior: contain`). Checked: every column's list ends inside its column (CTD 12/12, EI Starter Pack 10/10).
- **Horizontal scroll (follow-up, same day).** Two of my own rules broke it: `overscroll-behavior: contain` on the card lists also blocked HORIZONTAL trackpad swipes from reaching the board (now `-y` only), and `scrollbar-width: thin` — plus an older `scrollbar-color` on the board — make Chrome ignore `::-webkit-scrollbar`, so macOS showed only an overlay bar while scrolling. Both reset to `auto`; a 10px always-visible bar is drawn. A plain mouse wheel over a column header / gap now scrolls the board sideways (`onBoardWheel`); over a card list it still scrolls the list.
- **Product click "stuck, then loads again by itself".** First pick started the appointments + forms feeds without waiting, built an almost-empty board, then each feed emission re-ran `selectProduct`, which CLEARED the board before rebuilding (twice: appointments, then forms ~7 s later). Same full clear on every later feed / ticket / date-filter update. Now: `selectProduct` shows the skeleton until both feeds answered (`loadingStates.appointments` + `formsFeedLoaded`, max 20 s) and builds once (`buildSelectedProduct`); feeds call `refreshSelectedProduct()` — 300 ms debounce, rebuilds in place without clearing; a product switch shows the skeleton instead of an empty board. Forms feed with no enrolments yet, or erroring, no longer holds the skeleton. Measured in the pane on prod: first CTD click skeleton → full board at ~11 s with one build; EI Solution switch instant; back to CTD 2.3 s skeleton → board. The ~11 s first load is the two feeds themselves (appointments of the month + formsByClient) — a speed-up would be a separate change.

## Locked / Defaulted participants are Not Eligible (operator, 2026-12-03, all products)

- Product Overview's Eligible now also requires financial status not `locked` / `defaulted` (any case — the code base compares lowercase; `participant metadata.financialstatus`). Those products move to Not Eligible, so Overall = Eligible + Not Eligible still holds and Overall itself doesn't change. Purchased / Bonus / Add-on / This & Next Month follow Eligible.
- Why only the overview: Ready to Start / Yet to Start already require finance Regular or Fully paid (`isReadyToStart`); funnel steps, Awaiting Initiation and the Stages pool weren't in the ask and are unchanged.
- "Why not here?" names it: `Financial status is "locked" — Locked / Defaulted participants are Not Eligible.` Eligible / Not Eligible tooltips list the rule.

## Participant Submissions dialog (operator, 2026-12-03)

- **What:** clicking a card on the Stages board (plain column, Waiting, Scheduled, Scheduled onboarding — not the two onboarding groups that have Book buttons) opens "name · product · status" with that enrolment's **Forms** (formsByClient already loaded for the board, ✓ + date + View → shared `app-form-overlay-view`) and **VideoAsks** (`participantvideoask` where participantproductid == enrolment, read on open; title from the CTD sequence titles or `arenavideoask.title`; Play = `videoAskHlsUrl`; placeholder without videoaskid = ⚠ "Recorded, not uploaded", its VideoAsk found through the deliverable; no HLS yet = "Processing").
- **Enrolment id:** `card.enrolmentid || card.participantproductid || card.docid` — appointment / form cards carry the merged item's docid.
- **Form viewer layering:** the shared viewer renders inside the tab panel (`mat-tab-body`, z-index 1 stacking context), so no z-index on our dialog can put it underneath. The dialog's `*ngIf` adds `!formOverlay?.showOverlay` — hidden while a form is open, back (same data) when it closes. The viewer looks the name up in `mapProfile` (empty here) → `viewSubmissionForm` passes `mapprofile` too ("Unknown" before).
- **Build gotcha hit:** an arrow function in a template binding (`{ toDate: () => v.when }`) fails the Angular build silently — `ng serve` kept serving the old bundle. Moved to `formatWhen()`.
- **Verified in Chrome on prod:** Khushbu Agarwal (CTD) — 4 forms with dates + View, VideoAsks 01 Play, 02 / 03 ⚠; View shows the form on top, closing it restores the dialog. Shafina B (EI Solution, Scheduled card) — correct enrolment, Ongoing.
- **VideoAsk viewer (same day).** Each VideoAsk row's **Open** (replaced Play) opens the question next to the recorded answer: question from `arenavideoask.questiontype` ('image' | 'video') + `questionurl` (same fields `participant-videoask` uses; templates cached per session); answer = `videoAskHlsUrl` (Publitio 480p — never `fileurl`, which is becoming a Storage path). Not uploaded → the ⚠ explanation in the answer pane; uploaded but not converted → "still being converted". Sits at z-index 995 above the Submissions dialog (990), same layer, so no stacking issue. Verified: Khushbu Pre 01 — question video 1080×1920 7:21 and answer 270×480 1:30 both load; Pre 02 — question image + ⚠.
- **e2e hooks to register before push:** `ddc-subm-video-open`, `ddc-va-overlay`, `ddc-va-dialog`, `ddc-va-close`, `ddc-stage-card`, `ddc-stage-card-waiting`, `ddc-stage-card-scheduled`, `ddc-stage-card-onboarding`, `ddc-subm-overlay`, `ddc-subm-dialog`, `ddc-subm-close`, `ddc-subm-form-view` (`ddc-subm-video-play` was replaced by `ddc-subm-video-open`).

## Participant notes saved permanently (operator, 2026-12-03)

- **Bug:** `addNotes` pushed the dialog's result onto the in-memory row only (snackbar "Note Added Temporarily"), and `populateActionableCohorts` built every row with `generalnotes: []`. Nothing was ever written, so the 5–6 Stuck notes the team added are gone — they have to be re-entered. (The legacy `delivery-dashboard` and `product-initiation-dashboard` have the same temporary-only code; not touched.)
- **Store:** `participant metadata/<profile>.generalnotes` via `arrayUnion` — already used by the team (310 participants carry notes, same `{note, updatedby, updated}` shape) and read by the Journey Coach dashboards, so a note is visible there too. Cloud functions only `set(..., {merge: true})` on that doc, so notes survive their updates. Each entry adds `source: 'Delivery Dashboard'`, `section` (Stuck / Awaiting Initiation / …) and `product`.
- **Load:** Stuck, Awaiting Initiation, Ready to Start and Not consuming rows take `generalnotes` from `mapMetaData` (loaded once per page load — another user's new note shows after a reload). After a save, every row of that participant updates in place; snackbar "Note saved", or "Couldn't save the note" on failure (e.g. Firestore rules) instead of silently keeping it in memory.
- **Verified (Chrome, prod):** existing notes now appear — Stuck 7 of 52, Awaiting 95 of 548, Ready 42 of 164, Not consuming 1 of 7. **Save tested with the operator's OK (2026-12-03):** test note "TEST — notes save check (Delivery Dashboard), please ignore" added to Mohammed Asif (profile `hhxCMUCe1nRxTy6K0TTR`, Stuck, WiSH) through the dialog; after a full reload it is in participant metadata and on his Stuck and All rows. Removed the same day on the operator's OK: `arrayRemove` of that exact entry (matched on note text + `source`; it was his only note), re-read afterwards — 0 notes, profile fields intact.
- **Section tag:** tab-specific rows carry no `status` (only the All tab adds one), so the test note saved `section: ""`; now derived from `bottleneck` / `issuetype` (Stuck) / `initiatedtime` (Not consuming).

## CTD VideoAsk columns follow the delivery sequence (operator, 2026-12-05)

- **Prakash Reddy** (CTD 1st Cycle): 4 forms, CTD Diagnostics 4 Dec and CTD Review 5 Dec attended, no Implementation; his sequence has Post VideoAsk 01 "ready". He sat in **Review**, where an attended appointment only adds to the Completed count, not a card — and Post Video Ask needed an answer — so he showed nowhere.
- **Rule now:** a VideoAsk column is reached when any of its steps is ready / ongoing / completed in the participant's delivery sequence, or one is answered (`ctdVaProgress` = answers ∪ reached steps; used only for placement — card ticks still mean answered). Same order as before: forms → Pre Video Ask → Diagnostics → Implementation ×2 → Review → Post Video Ask.
- **Load order:** `loadCtdVideoAskStatus(productId)` now runs before the build for every ongoing CTD enrolment (both cycles), not after it for three columns; `computeCtdReadyForDiagnostics()` runs after the build (unchanged rule).
- **Effect (prod, 5 Dec, 1st Cycle):** Post Video Ask = Prakash (0/4, 01 Ready); Pre Video Ask = 8 (Divya Sekaran, Sourabh Agrawal now there with 01 "ready"; Nitish Nischal and Varadharaja Ranga have since answered all 3); Impact Valuation empty; Diagnostics Waiting = Tanya Tiwari, Sameena Shaikh, Varadharaja Ranga, Vipul Mahendra Bhugaonkar, Nitish Nischal. Pre / Post tooltips say "reached".

## Data fix: Khushbu Agarwal CTD Pre VideoAsk 02 uploaded by hand (operator, 2026-12-08, production)

- Why: the app (breakthroughs-flutter `arenaVideoAsk.dart`) marks a VideoAsk step completed and writes a placeholder before the background upload; her uploads for Pre 02 / 03 never finished (placeholders 29 Nov and again 6 Dec). The operator supplied the recording from Slack (`ata_videos_4a5a9665-866f-4378-a3f6-b7086e43d938.mp4`, 122 s, 576×1024 H.264).
- Done (operator: "only upload the video" — delivery step / deliverable not touched): `gcloud storage cp` to `gs://fir-sample-aae4a.appspot.com/videoask/videoask/2026-12-08 09:54:22.777029_<file>` (same path pattern as the app), then PATCH `participantvideoask/WQCP7mCrruJUL9fVPMcS` (her latest Pre 02 placeholder, 6 Dec, last in the deliverable's `fileref`) with exactly the app's success fields — filename, filetype, fileurl (Storage path), mediatype, docid, profileid `IRHjn7b7sLtln5mGh5qA`, videoaskid `g0H4WVABgGWbgc5QM5yT`, created `12/8/2026`, uploaded, addtohighlights false — `updateMask` limited to those, `currentDocument.exists=true`.
- Result: `videoAskHLS` converted it in ~25 s (`hls.id` `mTJ0pg1p`, 122.46 s 270×480); the viewer plays it.
- **Pre 03, same day, same way:** operator's second Slack file `ata_videos_dbe61684-7edf-4ad8-bb7c-f0f6a4800b39.mp4` (73.2 s) → `videoask/videoask/2026-12-08 09:58:36.341461_<file>` → PATCH her latest Pre 03 placeholder `participantvideoask/fiCPGYJe6UVZmjgPHMbE` (6 Dec), videoaskid `XIfy57RKtEmsdmHPw6lK`; converted to `jdwaaPoT` (73.2 s). Delivery step / deliverable not touched.
- **Empty placeholders deleted (operator: "Delete both"):** `participantvideoask/6Q5aPcEUIKkyc5AEfMQG` (Pre 02, 29 Nov) and `participantvideoask/jYoCoNpGWbowAnHZZPmf` (Pre 03, 29 Nov) — each re-checked as still empty (no videoaskid / fileurl / uploaded) and deleted in one commit with `removeAllFromArray` of its reference from the deliverable's `fileref` (`ECgN…` → [`WQCP…`], `c5Ab…` → [`fiCP…`]). Not recoverable. Card now "VideoAsks 3 / 3 answered", dialog lists exactly 01 / 02 / 03, all ✓.

## Data fix: Mythili Js CTD Pre VideoAsks 1–3 uploaded and steps completed (operator, 2026-12-13, production)

- Her CTD enrolment `b10KrKSfc0Xcmk6HIYwW` (profile `ky8IfZbGQ9MoD6GcP53K`, 1st Cycle, ongoing) had **no** participantvideoask records at all (not even placeholders); Pre 01 step "ready", Pre 02 / 03 not started. Operator supplied three Slack recordings: `ata_videos_66554eea-…` (41.8 s, Pre 1), `ata_videos_12657690-…` (68.2 s, Pre 2), `ata_videos_15e8995c-…` (17.7 s, Pre 3); same person, three different files.
- Operator chose **"Also complete the steps"**, so the app's full success path was mirrored per VideoAsk, in order: (1) upload to `videoask/videoask/<timestamp>_<file>`; (2) create `participantvideoask` with the app's fields (participantproductid, deliverableid, deliveryRef, productref, filename, filetype, fileurl, mediatype, docid, profileid, videoaskid, created, uploaded, addtohighlights) — `InTwzBT8fHRYn9MYdhpL`, `M8Ihgew7yHbb3W9jYdv7`, `azZ86cMebWGsRgOPyFVA`; (3) `participantdeliverysequence/<profile>`: that step completed, next step ready (the app's `updateDeliveryStatus`), PATCH guarded by `currentDocument.updateTime`; (4) deliverable `fileref` += answer (appendMissingElements) and status completed (deliverables `03IlgA3…`, `zKuoTCX…`, `iqIrhE1…`). Sequence written before the deliverable, 6 s apart, because `startParticipantNextDeliverySequence` rewrites the sequence's `products` on every deliverable update.
- Result: sequence steps 1–7 (4 forms + 3 Pre VideoAsks) completed, step 8 CTD Diagnostics **ready**; product still ongoing / Priority Mode; conversions `yitTuL3J` 41.8 s, `twoDzxec` 68.1 s, `MvANTQ5X` 17.7 s. Dashboard not re-checked on screen — the local dev server was down; data says her card = Pre Video Ask 3/3 and she is in Diagnostics Waiting.

## Data fix: Amber Jain CTD (Next Cycle) Pre VideoAsks 1–3 uploaded and steps completed (operator, 2026-12-14, production)

- Enrolment `F2Rc9N91LHqcMAzLfLL8` (profile `6bL1Me4G1Y3enOzrUOgD`, **Next Cycle**, ongoing): 4 forms completed, Pre 01 "ready", Pre 02 / 03 not started, no participantvideoask records. Operator supplied three WhatsApp videos (14 Dec 16:05): `…16.05.11.mp4` 84.6 s (Pre 1), `…16.05.38.mp4` 187.2 s (Pre 2), `…16.05.43.mp4` 31.6 s (Pre 3).
- Operator: "Yes, same as Mythili" — identical procedure (upload → answer record with the app's fields → sequence step completed + next ready, guarded by updateTime → deliverable `fileref` += answer and completed), one VideoAsk at a time. Answers `39tyAyhuP2ji0EcRPfjB`, `PVqQO5GF3iwlA94zGrpw`, `nKMxxc9m6JZq2Cl2R4iw`; deliverables `isu1szbqwiVEHAUjdysc`, `1NRfHSnUDFBnHDLfYBRl`, `Va34866vuvvvLg28Z55I`.
- Result: sequence steps 5–7 completed, step 8 (CTD Diagnostics) ready; product ongoing / Priority Mode; conversions `ktXw7ZS2` 84.6 s, `MBZRRwo3` 187.3 s, `Mkoki0r6` 31.6 s — all match the originals.

## Data fix: Indra Sharma CTD Pre VideoAsk 03 uploaded by hand (operator, 2026-12-21, production)

- Enrolment `kzEy2mDQwdKEUpOWCb1v` (profile `zocgEVvpAHfKsq5msSLP`, 1st Cycle, ongoing): steps 1–7 already completed, step 8 appointment ready. Pre 01 / 02 had real answers, but Pre 03's deliverable `jIxJlTjbCTWgSykKumgm` pointed at an empty placeholder `844t5m7ist7qVpxNFXvH` (created 15 Dec, no fileurl/videoaskid). That is the same failed-background-upload pattern as Khushbu.
- Operator supplied `WhatsApp Video 2026-12-18 at 18.02.21.mp4` (56.6 s). Upload only, same as Khushbu: copied to `videoask/videoask/2026-12-21 18:11:40.949670_WhatsApp_Video_2026-12-18_at_18.02.21.mp4`, then filled the placeholder with the app's fields (videoaskid `XIfy57RKtEmsdmHPw6lK`, PATCH limited by updateMask, guarded by updateTime). The sequence and deliverable were untouched because they were already completed and linked.
- Result: conversion `jLxZjA7e`, 56.6 s, matches the original; the deliverable is completed with `fileref` = [the answer].

## Data fix: Venkat Rasa R CTD (Next Cycle) Pre VideoAsk 03 uploaded by hand (operator, 2026-12-21, production)

- Enrolment `lOfjlLT6t93RDtjtUkLN` (profile `pvzTyKflZmBxoTIwxZqk`, Next Cycle, ongoing): the same pattern as Indra. Steps 1–7 were completed and step 8 appointment was ready, but Pre 03's deliverable `z7ZzZ7mDp8Orfsv29W7d` linked an empty placeholder `e08dmMYlsd3bbyRPyvRq` (17 Dec).
- Operator supplied `53172132-0407-4ce5-a99b-6073525d996f.MP4` (57.9 s). Upload only: copied to `videoask/videoask/2026-12-21 18:15:16.632721_53172132-0407-4ce5-a99b-6073525d996f.mp4`, then filled the placeholder with the app's fields (guarded by updateTime).
- Result: conversion `dhh1NZ9a`, 57.9 s, matches the original; the deliverable is completed and linked.
- Third empty Pre 03 placeholder in a week (Khushbu, Indra, Venkat): the app's failed background upload still writes the record and completes the step. That is the Flutter fix noted earlier, still not acted on.

## Data fix: Kumail Haider CTD (Next Cycle) Pre VideoAsks 1–3 uploaded and steps completed (operator, 2026-12-21, production)

- Enrolment `5C7ZmLhAFKFZdQ6sM20r` (profile `xTvjzxJulrWHCzpDiRKN`, Next Cycle, ongoing): 4 forms completed, Pre 01 "ready", Pre 02 / 03 not started, no answer records. That is the Mythili/Amber case, not a placeholder. Operator supplied three WhatsApp videos (21 Dec): `…12.57.19.mp4` 223.9 s (Pre 1), `…13.05.30.mp4` 198.9 s (Pre 2), `…13.05.34.mp4` 73.6 s (Pre 3).
- Operator chose "Upload and complete": the same procedure as Mythili, one VideoAsk at a time. Answers `M0elsBbU0jECcnuPvVmD`, `i0vxwwGPngOJQSSM5ayk`, `smlAXlNVkEVOoflT4jgZ`; deliverables `KgaOHf5XqRB4Pyvy7JMl`, `ETEbUeL4K3TXtg7xbOEp`, `IvvCjq3KpyBPQGLnu1bW`.
- Result: steps 1–7 completed, step 8 (appointment) ready; product ongoing. Conversions `osooQSMl` 223.9 s, `H39MLjpb` 198.9 s, `DwWexLBL` 73.6 s all match the originals.
- Verification note: downloading the converted files is slow for long videos (the check timed out at 10 min); probing the redirected URL with `ffprobe` reads the duration in seconds.

## Data fix: Shalini Srivastava CTD (Next Cycle) Pre VideoAsks 02–03 uploaded by hand (operator, 2026-12-22, production)

- Active enrolment `Phq7eQR3kHDqSRyJ1OMk` (profile `JfLzX22a04N9tUGHpF2h`, Next Cycle, ongoing; a second, cancelled CTD enrolment `qsAjhDNDwIprVyGXi5V9` was left alone): steps 1–7 completed, step 8 appointment ongoing. Pre 01 had a real answer; Pre 02 / 03 deliverables (`gcU2PvX8Vih84QHTv4Ai`, `vwgaKYQX3JToLot8melm`) linked empty placeholders `ar7xD3YVuinssPQBPZaU` / `85ciHGdxwDCqmG2zFNrZ` (17 Dec). That is the failed-upload pattern again; this time two in one participant.
- Operator supplied `WhatsApp Video 2026-12-21 at 18.42.35.mp4` (38.6 s, Pre 2) and `…18.42.42.mp4` (46.4 s, Pre 3). Upload only: each copied to `videoask/videoask/<ts>_<name>`, then the placeholder filled with the app's fields (guarded by updateTime).
- Result: conversions `eG1gkSWZ` 38.6 s and `vwgRfcnH` 46.4 s match the originals; both deliverables are completed and linked.

## Data fix: Shyamrao Ashtagi CTD (1st Cycle) Pre VideoAsks 1–3 uploaded (operator, 2026-12-22, production)

- Enrolment `Frj91cUnAiXLOItUElU5` (profile `j65MYA4zlfZlUQ5vZv3I`, 1st Cycle, ongoing). His sequence has 3 forms, then Pre 01–03 (steps 4–6), then a form (7), then the appointments. Found: Pre 01 step **completed (12:35 IST today) with no answer record at all and an empty `fileref`**. That is a new variant: not even the empty placeholder was written. Pre 02, Pre 03 and the step 7 form were all "ready" at once, and there were no CTD answer records (his 6 other answers belong to other products).
- Operator supplied three WhatsApp videos (22 Dec): `…12.22.06.mp4` 45.3 s (Pre 1), `…12.25.13.mp4` 71.8 s (Pre 2), `…12.27.16.mp4` 59.5 s (Pre 3).
- Pre 1: created answer `1Ku5TGQTKogYFrRjqotP` and linked it to deliverable `KohVibFZbCCcojPOVeIp`; the step was left as it was (already completed). Pre 2 / Pre 3: the operator's Kumail rule ("Upload and complete"): answers `OPDiaCY0uO0l5AbiJUG0` / `UHJ2fHdnWzoXo5dlQKZR`, steps 5–6 completed, deliverables `CybFb8z0x9UFzvDvzEsG` / `lLNgliwZv03Jz9C7PhO3` completed + linked. The script only sets the next step "ready" if it is not already completed/ongoing.
- Result: steps 1–6 completed, step 7 (form) ready; product ongoing. Conversions `RwiJSmaj` 45.4 s, `LiPJHJvL` 71.9 s, `bnlyBwQ8` 59.5 s all match the originals.

## Pending

- UI check while signed in (the code compiles on the dev server; the page is auth-gated).
- e2e: register `ddc-btn-ctd-appt`, `ddc-ctd-cycle-first`, `ddc-ctd-cycle-next`, `ddc-chip-addon` and `ddc-btn-addon` in the delivery-dashboard suite before pushing.
- e2e: also register the "Why not here?" hooks listed above.
- Team decision: 206 latest completed records have no completion date and count in every period.
- **Guard added before push (e2e found it):** `loadCtdVideoAsk` returns early when the CTD product id is missing
  or a merged `group:` id. The journey seed has no CTD product card, so `productId` was `undefined` and
  `doc('products', undefined)` threw ("CTD VideoAsk load failed … reading 'indexOf'") — DDC-CTD-01/02 failed on
  the console guard. Production has the card, so it was unaffected. Hub DDC-CTD-01 now expects the 12 columns.
