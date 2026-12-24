# Pull `feature/sas-design-round-3` into charan-release (2026-12-24)

Operator: "pull all". Source tip `1881e0a8` (18 Dec). Merge base `e8e2640` (development, 15 Dec). No earlier pull from this branch.

## What came in
Ten commits: SAS design rounds 3 and 4, the shared "who cancelled?" dialog on every cancel, the JC-booking block in the studio, and A&H feedback (one Overview tab, specialist name in Update Status, "Participant didn't show up" once a session has started). The WHY for each lives in the branch's own journals, now in this tree:
`2026-12-04-sas-design-round-3.md`, `2026-12-11-sas-design-round-4.md`, `2026-12-16-sas-ah-feedback.md`, and their plans.

## How it was merged
- 40 files: our copy equalled the merge base, or the file is new, so the branch's file was taken whole.
- 4 files: 3-way merge from `e8e2640`.
  - `journeycoach-dashboard.component.ts/html`: clean (our Sashong pull c2681368 kept).
  - `book-appointment.component.ts`: one conflict. **Kept ours.** Our `appointmentsFor()` (b852c58e, the 16 Dec production crash fix) already skips a missing deliverable and also counts it; the branch's inline loop did only the skip.
  - `book-appointment.component.spec.ts`: one conflict. Kept both sides' tests (our two crash tests + the branch's "product enrolled twice" test).
- `tsc` (app) clean; `ng build --configuration development` passes.

## Things to know before the push
- **New collection `availability_studio_filters`** (specialist groups, C/U/D from the studio). Production refuses new collections until a console rule is added.
- **Gate (hub main f5035b3, base origin/development):** blocked.
  - 83 new hooks have no spec: 67 `sas-*`, 13 `csd-*` (cancel dialog), `ad-cancelled-by`, `ad-cancelled-note`, `jcd-sched-cancelled-by`.
  - 5 hooks the specs drive are gone on purpose: `jschd-btn-008`, `jschd-txt-009`, `jschd-btn-010` (the schedule dialog's own cancel block, replaced by the shared dialog) and `sas-home-month-count`, `sas-util-role` (round 4 redesign). The hub specs must drop them.
  - 139 `opd-*` "missing" is not ours: the gate reads the working tree and the Opportunities Dashboard is in today's development (#514), not yet merged here. It clears after the merge of origin/development.
  - `authguard.service.ts` is cross-cutting, so every suite runs.

## Revert guide (per screen)
Restore the file from the commit before this pull (`git checkout <pre-pull> -- <path>`), per screen:

| Screen | Files |
|---|---|
| Specialist Appointment Studio | `src/app/Scheduling/specialist-appointment-studio/*` (component ts/html/css/spec, `sas-logic*`, `specialist-appointment.service.ts`) |
| Shared cancel dialog | delete `src/app/Scheduling/cancel-session/`; then also revert every caller below, or they fail to compile |
| authguard `cancelAppointment` | `src/app/authguard.service.ts` |
| Appointment detail / calendar | `src/app/Scheduling/appointment-detail/*`, `appointment-calendar.component.ts` |
| Mark status / zoom status update | `src/app/Scheduling/mark-appointment-status/*`, `appointment-zoom-view/appointment-status-update/*` |
| Booking | `src/app/Scheduling/book-appointment/appointment-booking.service*.ts`, `book-appointment.component*.ts` (keep our `appointmentsFor`) |
| Journey schedule / reschedule dialogs | `Journey Onboarding/schedule-dialog/*` (delete `cancel-booked-call.ts`), `reschedule-dialog.component.ts` |
| Onboarding pipeline / remark / delivery dashboard / JC dashboard | `onboarding-pipeline.component.ts`, `onboarding-remark-save.ts`, `delivery-dashboard-clone.component.ts`, `journeycoach-dashboard.component.ts/html` |

## Reschedule entry point hidden (operator, 2026-12-24)
"Keep the reschedule code but comment out the place where it is opening." The only place that opens reschedule is the studio's upcoming-session menu item `sas-home-menu-reschedule` (`specialist-appointment-studio.component.html`, ~line 350). It is wrapped in an HTML comment. Kept as-is: `reschedule()`, `cancelFlow(…, 'reschedule')`, the cancel dialog's reschedule mode, Book Session's `rescheduleFrom` / `sas-book-reschedule` note (now unreachable), and `appointment-booking.service`'s `rescheduledto/from` links. Not touched: the onboarding-pipeline and JC-dashboard "Schedule / Re-Schedule" buttons. They are the one Schedule button whose label changes, not a reschedule flow.
**Revert:** remove the `<!-- Reschedule hidden … -->` wrapper around that line.

## Pending
Hub spec for the 83 hooks + drop the 5 removed ones; production rule for `availability_studio_filters`; then the usual commit → merge development → push.
