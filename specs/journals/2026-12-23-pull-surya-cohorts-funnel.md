# 2026-12-23 — Pull from surya-development: cohorts, product funnel, queue v3 (+ 2 Cloud Functions)

Operator: "get all angular code and pull 1,2 cloud functions" (after the scheduling release).

## Angular (charan-release, uncommitted)

All 12 files were unchanged on our side since the merge base (`935112c9`), but taking them whole was **wrong**. Surya's merge of development (fc477914) kept his older copies of product funnel and big ladder, which silently dropped our Dec 18 hooks (`bld-*`, `pf-bar-*`) and the approve fix (fe912eff). So every file was 3-way merged from `9f962883`, the Surya commit we last pulled (c2681368):

- Cohort management, manage cohorts, queue v3, the EPC `.ts` and the product funnel `.css` came out equal to Surya's file.
- Big ladder and the EPC/product funnel `.html` merged cleanly, keeping our lines. The merge put `showImpactTab()` in twice; the copy was removed (TS2393).
- Product funnel `.ts`: our 11 edits since `9f962883` were applied as a patch on Surya's file. 8 applied. 3 were dropped because Surya rewrote that code: `runApprove` now takes a WriteBatch, the failures/Retry dialog is commented out, and his request object already carries `profileid` + `productref`.
- 11 new controls got hooks for the gate: `cman-review-logs`, `cman-warn-badge`, `cman-elp-close`, `cman-elp-select-all`, `cman-elp-last-only`, `cman-elp-apply`, `cman-elp-apply-selected`, `cman-cfm-cancel`, `cman-cfm-ok`, `cman-rmc-review`, `pf-update-col-all`. Registered in hub PR #57.
- **Lesson:** "ours = merge base" is not enough when the other branch merged development and resolved conflicts with its own stale copy. Check the base the other side last shared with us.

| # | Screen | Files | Surya commit |
|---|---|---|---|
| 1 | Product funnel | `Events/event-participation-confirmations/product-funnel.component.{ts,html,css}` | fc477914 |
| 2 | Event participation confirmations | `event-participation-confirmations.component.{ts,html}` | 56226244, 6bd9d38f |
| 3 | Cohort management | `big/cohort-management/cohort-management.component.{ts,html,css}` | 8f544f71 |
| 4 | Manage cohorts | `big/manage-coherts/manage-coherts.component.ts` | 8f544f71 |
| 5 | Big ladder | `big/big-ladder/big-ladder.component.{ts,html}` | fc477914 |
| 6 | Queue creation v3 | `queue system/queue-creation-v3/queue-creation-v3.component.ts` | 59ce1ae3 |

- Type check clean; readiness gate from hub main (after PR #57): MATCHED, suites `events` + `queue`.
- Data: writes go to `big cohorts` and `big cohorts log`. Both already exist in production, so no new rules are needed. None of the new queries needs a composite index (equality / `in` / `array-contains` only).
- The planner and Participant Intelligence were already pulled earlier today. Their remaining differences from Surya's branch are ours: test hooks, statuses, and the shared audience engine replacing his in-screen filter code.

## Cloud Functions (branch `feature/surya-cohort-support` in `../starlabs-cloud-function-planner-mem`, uncommitted)

| Function | Change | Notes |
|---|---|---|
| `updateTemporaryCohort` | new `functions/components/bigcohorts.js` + `index.js` require/export | Daily 00:10 Asia/Kolkata (asia-south1). Sets temporary `big cohorts` past `endDate` to `nonactive`. **Needs the composite index `big cohorts (isTemporary, status, endDate)`**: READY on starlabs-test, building on production (created 2026-12-23). Without it the nightly query fails (caught and logged; nothing changes). |
| `dashboardcustomersupport` | `functions/components/clientissue.js` = Surya tip `7d41f83` (re-pulled 2026-12-24 after his `489aa59`) | Only the **SalesCRM** post (`updatepersonfromstarlabs`) is disabled. The Watson post and the full `profile_data` read stay as on development. Also `participant metadata` `.set(…, {merge:true})` becomes `.update(…)` (his 0abb701): a ticket for a profile with no metadata doc now throws and logs instead of creating the doc. |

- Not pulled: `onEventApprovalProductMode` (its new Postmark and WATI templates must exist first).
- Manifest regenerated (177 functions).

## Revert guide

- Angular, one screen: `git show 935112c9:<file> > <file>` for that screen's files in the table above (our pre-pull copies), then drop its hooks from the hub specs.
- Functions: drop `bigcohorts.js` and the two `index.js` lines; `git show origin/development:functions/components/clientissue.js > functions/components/clientissue.js`; regenerate the manifest.

## Shipped (2026-12-24)

- Angular: `charan-release` pushed (`290e696d`); CI suites `events` + `queue` green; hub PR #57 merged first.
- Functions: PR #10 merged into functions `development` (`673cbc6`). `updateTemporaryCohort` + `dashboardcustomersupport` deployed manually to starlabs-test and production. The production scheduler job is ENABLED (asia-south1, 00:10 Asia/Kolkata). The `big cohorts` index is READY on both projects.
- The predeploy loop guard needs **Java 21** (the machine defaults to 17): deploy with `JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH`. The guard reported 0 executions for `dashboardcustomersupport` (not loaded in `index.emulator.js`), so it gave that function no coverage.
