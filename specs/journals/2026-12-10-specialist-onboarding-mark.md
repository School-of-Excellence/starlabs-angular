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

## Revert guide (per screen)
- **mark-appointment-status.component.ts**: delete the `// Journey onboarding marked Attended → …` block in
  `updateAppointmentStatus()` and the three imports (`firstValueFrom`, `OnboardingRemarkComponent`, the helper).
- **journeycoach-dashboard.component.ts**: in `markOnboarded()` replace `saveOnboardingRemark(...)` with the old two
  `updateDoc`s (pjp ← value minus `salesleadsData`; `salesleads/<salesleadsData.docid>` ← `{referral}`); in
  `fetchData()` put back `this.ngOnDestroy();` (brings back the refresh bug); drop the `markForCheck` / empty-list
  lines at the end of the appointments listener; drop the helper import.
- Delete `onboarding-remark/onboarding-remark-save.ts`.
