# 2026-12-10 — Specialist marks onboarding with the onboarding report; Overall Participants updates live

Plan: `specs/plans/2026-12-10-specialist-onboarding-mark.md` (operator-approved).

## Why
- A journey onboarding marked done from the **Specialist Appointment Studio** (detail → Update Status →
  `mark-appointment-status`) wrote only the appointment. The journey product never became `onboarded`, so the
  participant never counted as onboarded on the Journey Coach dashboard (prod example: Anand Kakarla, 8 Dec 2026).
  Only the dashboard's To Be Onboarded → Mark Onboard (onboarding report dialog) set it.
- **Overall Participants** showed a newly scheduled coaching call only after a page refresh. Root cause:
  `fetchData()` called `ngOnDestroy()`, which stopped EVERY listener; `fetchData` restarts only the date-scoped ones,
  and the `appointments` listener (started once in init) stayed dead right after the first load. The view is also
  OnPush and that listener never called `markForCheck()`.

## Change
| File | Change |
|---|---|
| `Journey Onboarding/onboarding-remark/onboarding-remark-save.ts` (new) | `saveOnboardingRemark()` — journey product update + sale referral (moved from the dashboard). `buildOnboardingRemarkData()` — dialog data from just the journey product id (reads that product, journey names, and only the participant + onboarded-by profiles) |
| `journeycoach-dashboard.component.ts` `markOnboarded()` | Uses `saveOnboardingRemark`; still marks the appointment attended itself |
| `journeycoach-dashboard.component.ts` `fetchData()` | Stops every listener EXCEPT `appointments` (was `this.ngOnDestroy()`) |
| `journeycoach-dashboard.component.ts` appointments listener | `markForCheck()` every emission; empty list clears the map |
| `Scheduling/mark-appointment-status/mark-appointment-status.component.ts` | `onboarding == true` + Attended → opens the onboarding report; submitted → `saveOnboardingRemark` then the usual appointment update; closed → nothing saved, snackbar |

Mark Status is also opened from the appointment calendar, appointment studio, Zoom view and the pending-status list:
an onboarding marked Attended from any of those now opens the report too. Journey coaching (non-onboarding) marking
is unchanged — Mark Status already sets `attended`, which is what Overall Participants' "Mark Complete" does.

## Verified (starlabs-test, throwaway worktree `starlabs-angular-sched-test` :4350)
- `tsc -p tsconfig.app.json --noEmit`: no errors in the changed files.
- Specialist studio (A&H view) → Tester 102's Journey Onboarding (`appointments/3uBI6LQQ5AjndVhfbd1q`, moved to
  9 Dec 23:30 IST so it counts as ended) → Update Status → Attended → **Onboard Remark opened** (participant, journey
  uP!, coach Ragavendhiran Sankar). Submitted with Onboard Done Yes + report + referral No → appointment
  `attended: true`; `participantjourneyproduct/W6UFxPE7U1acTYMx0JRm` `onboarded: true`, `onboardedtime` 10 Dec 11:00,
  report saved; `salesleads/J4yXwUeYzZZNeMVoqlsJ.referral: "No"`; Slack completion post sent.
- Same, report closed with X → appointment stayed `attended: false`.
- Dashboard: `appointments` listener now `open` after load (was `closed` before the fix). Overall Participants →
  Schedule coaching on **Zoom**: Nanda 222 (11 Dec 11:00, `SBusGpH8NfJKqB8TcdBa`) and No Name/test75 (11:30,
  `NZCNR0qJlX4LFolkqtlL`) — row changed from "Schedule" to the booked time with no refresh; `platform: zoom`; both
  Slack booking posts sent. `zoomurl` is empty (the coach has no EISzoomcontact on starlabs-test).
- Journey **coaching** from the specialist studio: No Name's Zoom coaching (`NZCNR0qJlX4LFolkqtlL`, moved to
  10 Dec 00:00 IST so it counts as ended) → Update Status → Attended → no report dialog (correct for coaching) →
  `attended: true`, `totalminutes: 30`; Slack completion post sent. The Overall Participants tab, open the whole time
  and never reloaded, switched that row from "DEC 10 12:00AM / Mark Complete" to "Completed / Book Again" by itself.
- Left on starlabs-test: Zoom coaching bookings for seeded TEST Defaulted C1/C2 (`gfyQegvRFVWvvs7uykgN`,
  `NYeBo43t6NTVL9FJU2kv`, 11 Dec 10:00/10:30) — those seed users have no `profile_data`, so the booking trigger
  stopped early (no email/Slack); and an OpenVidu coaching for Arun Selvakumar (`nYT0hoS4Zng5oQeY76PF`, 11 Dec 09:00).
  Tester 102's onboarding is back to pending (attended false) with its journey product onboarded.

## Marking a session completed before its end time (checked, no code change)
Operator asked that any appointment can be marked completed once it has started, not only after the end time.
The studio's "Update status" button / "Completion pending" pill are end-time based (`sas-logic.ts` `apptStatus`:
ended + unmarked = Pending), but the detail dialog (`AppointmentDetailComponent`) already enables Update Status
once `starttime < now`. Tested on starlabs-test: Nanda 222's Zoom coaching (`SBusGpH8NfJKqB8TcdBa`) set to run
20:06–20:36 UTC; at 20:20 UTC, Upcoming → ⋯ → View details → Update Status → Appointment Happened Successfully →
`attended: true`, `totalminutes: 30`; it left Upcoming. A separate "Update status" button on in-session rows was built
and removed again on operator instruction ("no new button"); the studio files are back to the committed version.

## Overall Participants: Live pill + ⋯ → View details (operator, 2026-12-10)
Asked for after "where and what status shows while a call is live": the Journey Coach dashboard's Overall Participants
had no live indicator (booked time + Mark Complete only), and no way to reach the appointment detail dialog.
- **Live pill** (`jcd-span-coach-live`) under the coach button while the coaching call is running: started, not ended,
  not attended, not cancelled — the same rule as the Specialist Appointment Studio's "In session" (`isCoachLive()`).
  A 30 s `setInterval` → `markForCheck()` (`liveTick`, cleared in `ngOnDestroy`) because the table is OnPush and the
  pill depends on the clock, not on data.
- **⋯ → View details** (`jcd-btn-coach-menu`, `jcd-btn-coach-details`) beside Mark Complete / Book Again opens
  `AppointmentDetailComponent` with the same data shape the studio's `buildMeta` gives (`openCoachDetail()`).
  Its Update Status is on once the start time passes, so a call can be marked completed during it. Cancel is off
  here (`disableCancel`) — cancelling stays in the studio. The appointments listener redraws the row after marking.
- The Mark JC Complete cell is `inline-flex nowrap` so the ⋯ stays beside the button.
- Tested on starlabs-test (:4350): gcloud auth had expired, so instead of moving a booking in the DB the in-page copy
  of Arun Selvakumar's booked call was shifted to "started 5 min ago" — LIVE pill showed on that row only; ⋯ → View
  details showed Update Status + Close (no Cancel); Update Status opened Mark Status for Arun Selvakumar; closed
  without saving. The studio test earlier proved marking during a call saves.
- e2e (hub `journey/coach-dashboards.spec.ts`): JCD-09 drives all three new hooks (`jcd-span-coach-live`,
  `jcd-btn-coach-menu`, `jcd-btn-coach-details`) against a seeded NOW / NEXT / DONE world; JCD-08 covers Onboarded this
  month with an upgraded product. Both green on the local emulator lane (2026-12-10).

## Revert guide (per screen)
- **mark-appointment-status.component.ts**: delete the `// Journey onboarding marked Attended → …` block in
  `updateAppointmentStatus()` and the three imports (`firstValueFrom`, `OnboardingRemarkComponent`, the helper).
- **journeycoach-dashboard.component.ts**: in `markOnboarded()` replace `saveOnboardingRemark(...)` with the old two
  `updateDoc`s (pjp ← value minus `salesleadsData`; `salesleads/<salesleadsData.docid>` ← `{referral}`); in
  `fetchData()` put back `this.ngOnDestroy();` (brings back the refresh bug); drop the `markForCheck` / empty-list
  lines at the end of the appointments listener; drop the helper import.
- Delete `onboarding-remark/onboarding-remark-save.ts`.
- **Overall Participants Live pill / ⋯ menu** (journeycoach-dashboard): html — remove the `jcd-span-coach-live`
  span in the journeyplan cell, the ⋯ button + `mat-menu #coachMenu` in the markcoach cell, and the markcoach span's
  inline style; ts — remove `liveTick` (field, `setInterval` in `ngOnInit`, `clearInterval` in `ngOnDestroy`),
  `isCoachLive()`, `openCoachDetail()` and the `AppointmentDetailComponent` import; css — remove the `.jcd-live-pill`,
  `@keyframes jcdLivePulse` and `.jcd-coach-menu-btn` block at the end.
