# Plan: workshop config → Settings → Auto communication (2026-12-21)

The operator asked for this on 2026-12-21 and approved the mockup and the rules in chat.

## What
1. **A section "Auto communication"** in Settings → Communication, after Mail template.
   - One switch for the workshop.
   - Every main challenge is listed (zoom calls are not). Each has **In progress** and **Not started**, with: hours,
     Once / Every night + "Stop after N nights", a WhatsApp (WATI) template, an email template, and what fills each variable.
   - The two rules the operator wanted visible are hints on the screen: in-progress hours count from the last completed
     activity; on the first night everyone already past the hours gets the message.
2. **Saved to `workshopsettings/{workshop id}.autocommunication`** (not `workshopconfiguration`), with
   `mergeFields: ['workshopid', 'autocommunication']`. The shape is in
   `settings/auto-communication/auto-communication.ts`.
3. **Sent at 9 PM by the existing cloud function** `workshopautocommunicationschedule` (components/workshop.js), which now
   also calls `sendChallengeAutoCommunication`. No new cloud function.

## Rules
- **In progress** = at least one activity of the current main challenge done. **Not started** = none done, and the person has
  reached that challenge. A person only ever gets the reminder of the one challenge they are on.
- **When the hours start:** In progress: the last completed activity. Not started: the date the last main challenge was
  completed; the enrolment for the first challenge; the challenge's own start date when that is later.
- **Start date not reached:** no message. Dates and times are read in IST.
- **Once / Every night** is a setting per challenge and status. Every night stops after N nights.
- **An empty template** means that channel is not sent.
- **Not sent to:** workshops not live anywhere or marked completed, people on delivery hold, people still queued for the
  workshop, people whose evergreen days have ended (the app shows them the completion page), deleted accounts.
- The daily evergreen WhatsApp is unchanged and independent: one failing does not stop the other.

## Decisions (and why)
- **What was sent is kept in `workshopautocommunicationlogs`**, one doc per participant workshop + challenge + status,
  counted per channel and written BEFORE the send. A run that starts twice never sends twice. When WATI answers that it did
  not send (template not approved, no credit), it is not counted and the next night tries again.
- **5 sends at a time**, and no new send after 8 minutes (the function stops at 9). The rest go the next night.
- **Saves on its own**, like Mail template. Leaving the page with unsaved changes asks first.

## Verification
- Unit: `auto-communication.unit.spec.ts` (StarLabs), `workshop-auto-communication.test.js` (cloud functions).
- E2E: hub `workshops/workshop-auto-communication.spec.ts` (WAC-01..04).
- Rehearsal on live data with every send and write replaced by a stub.
