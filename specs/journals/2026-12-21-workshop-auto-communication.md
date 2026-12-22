# Journal: workshop auto communication (2026-12-21)

Plan: `specs/plans/2026-12-21-workshop-auto-communication.md`.

## Built
- StarLabs: `settings/auto-communication/` (component, model, unit spec), a section in `workshop-settingsv2`, the leave
  warning in `workshop-configurationv2.component.ts`, and `WorkshopChallengesv2Component.loadWatiTemplates` made static so
  both screens read the WATI list the same way.
- Cloud functions: `sendChallengeAutoCommunication` in `components/workshop.js`. The daily message moved into
  `sendDailyWorkshopCommunication` with its body unchanged, because its early returns would have skipped the new part.

## Rehearsal on live data (2026-12-21, nothing sent, nothing written)
In progress 12 h, Not started 24 h, Once, switched on for all 7 live workshops:

| Workshop | People | First night |
|---|---|---|
| How to Become an Installation Genius (WOTnOfp3) | 684 | 635 |
| n3onsQOp | 151 | 137 |
| NlMLGPs4 | 87 | 16 |
| 9D4ZBC4w | 94 | 14 |
| 1xQdo4Mp | 52 | 9 |
| 8CY7HsrH | 360 | 8 |
| WB7ljrWA | 4 | 1 |

The same night again: 0. The next night: 45. The four evergreen workshops with small numbers have mostly people whose 30 days
are over; those are left out.

## Good to know
- `workshopsettings` keys now: dashboardaccess, mail, q&a, zoomattendance, autocommunication. Each section saves only its own.
- Challenge ids repeat across duplicated workshops, so the sent record is keyed by the participant's own document.

## 2026-12-21, evening — "unable to select the wati template … and very slow" (operator)

Two real defects, both missed because the tests used 3 templates and Playwright's instant, self-scrolling click:

1. `filteredRows()` made new row objects on every check, so Angular rebuilt every row of the open list at each event
   (602 rows built 3 times to open; 3 more times by one click + two keys). A row replaced between mouse-down and
   mouse-up never gets its click. Now built once per loaded list (`list()`), with a `trackBy`: 602 built, 0 rebuilt;
   at 4x CPU throttle open 706 → 466 ms, click + 2 keys 711 → 230 ms, typing 20 letters 1781 → 607 ms.
2. A list opened low on the page hung below the window (1440x900, first challenge, Not started: 0 of 7 rows
   reachable). `revealPopover()` scrolls it into view when it opens and when its templates arrive.

Also asked: saving with one challenge of five, Not started only, WhatsApp only. It was already allowed; now pinned.
Hub: WAC-05 (long list, a held mouse click), WAC-06 (the operator's save case), WAC-07 (list low on the page). 7/7.
Not changed: how long WATI itself takes to answer (200 templates a page, one page after another).

## 2026-12-21, evening — cases for the rest, and three problems found by reading (fixed below)

Hub `0db9883`: WAC-08..12 and a new file WAS-01..06, where a rule saved on the screen goes through the real
`sendChallengeAutoCommunication` with WATI recorded. The 10 `wac-*` hooks no case drove would have blocked the push. WAS skips
itself until `workshop.js` is on the cloud function's `development`; the jest files there are gitignored, so CI had nothing for the
sending. Written and type checked, not run.

1. **Off can't be saved while a rule is incomplete.** `save()` and the button stop on `blocker` whatever the switch says. If a
   template gains a variable after the setup was saved, the admin can't switch it off here, and the 9 PM messages go on.
2. **An email template without recorded variables only warns** (`wac-vars-unknown`); it can be saved and the email goes out with blanks.
3. **A new workshop shows "Getting the saved auto communication…" for ever**: its data is null, so the section never gets an id, and
   the "Save the Enrollment page first" text is never reached. No case, it would fail.

Older, in the daily message: `sendWatiWorkshopMessage` posts the day's text as typed. WhatsApp refuses a value with a line break, so
a day whose text has one goes to nobody (the reminder and the enrolment message join the lines first, `watiTemplateValue`).

## 2026-12-21, night — "yes fix all four, i'll deploy the cloud function" (operator)

1. **Off can always be saved.** While a rule is incomplete, Save then stores the switch alone (`autocommunication.enabled`), and the
   line says so. Why not the whole map: it would store half-filled rules, or silently drop them. Why it matters: the 9 PM job looks
   only at the switch, so Off must never depend on anything else.
   The other half: rules can now be incomplete while Off, so **switching On from Off reads the templates in use again** and Save
   waits for them, also when nobody opened a challenge. It refuses a new variable without a value and a template that is no longer
   approved. If they can't be read: "Could not load the templates to check them", Try again. While it is already on, a template that
   is gone stays a warning only, so other rules can still be changed.
2. **An email template without recorded variables blocks Save.** The text says to save it again in the template editor; "Check again"
   next to it reads the templates once more, otherwise only a page reload would help and lose the unsaved rules.
3. **New workshop:** "Save the Enrollment page first — it creates the workshop." The section appears by itself once it exists.
4. **Daily message:** `sendWatiWorkshopMessage` joins the lines of every value (`watiTemplateValue`), as the reminder does. Only
   `workshopautocommunicationschedule` uses it. The operator deploys.

Left open: a template that gains a variable while auto communication is already ON sends it blank until someone opens the section. The
screen can't see it; the 9 PM job would have to compare. The enrolment email behaves the same.

Checked in the running app on the emulator with WATI answered locally, jest 47/47, strict template check, readiness. Hub: WAC-04, 09, 10
changed, WAC-13 and 14 new, WAS-06 with a text on several lines; the Playwright cases were not run. Two reviewers found the missing-template
and the read-once gaps, and that WAC-10 would have failed in CI: **the emulator words a refusal "false for 'get' @ L5", never
"insufficient permissions"**, so a console guard has to match the app's own words.

Later the same night: `workshop.js` committed alone as cloud-function `751db60` and pushed to `nanda-development` and `development`
(operator). It carries auto communication, the daily WhatsApp changes and the EiFlix sender. The uncommitted edits in `communication.js`
and `user_registration.js` are not ours and were left out. A push to that `development` starts `deploy-functions` → **starlabs-test** only;
production stays a manual deploy. WAS-01..06 and WEE-04 no longer skip themselves in CI.
