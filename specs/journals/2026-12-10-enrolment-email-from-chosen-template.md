# 2026-12-10 — The enrolment email is the template chosen in Settings → Mail template

Plan: `specs/plans/2026-12-10-enrolment-email-from-chosen-template.md`.

## The question, and the confusion first
The operator asked whether the Settings → Mail template → "Email template" picker is live, and what is pending to send
the enrolment email with it "not static as currently we have". My first answer listed too much at once ("i cant
understand… i want clear understanding"); the short version that worked: **today the picker saves a choice that
nothing reads; the enrolment email is a fixed design filled from Subject / Description.** One question was then
asked — what if no template is chosen? — and the operator answered **"Send no email."**

## What was true before the change (production, read-only checks)
- The picker shipped with the 18 Nov work (`d58de057`, on `production`). It saves `workshopsettings/{id}.mail`;
  its own plan (2026-11-17) said "Nothing sends this email yet". No cloud function read `workshopsettings`.
- 0 of 21 workshops had a template chosen; 19 had the old subject + description filled, 2 had none.
- `workshopenrolledwatti` revision 00036 (9 Dec 20:33 IST) sent one of three fixed Postmark templates by workshop type,
  and only when subject + description were filled.

## Why each piece landed the way it did
- **No template → no email** is the operator's explicit choice, over "keep the old fixed email as a fallback". The
  consequence was spelled out before building (every workshop stops sending until a template is chosen).
- **A chosen template that is not sendable** (deleted, inactive, not Postmark-approved, edited and not re-validated,
  rejected) also sends nothing and logs a warning. Same rule as the zoom popup email
  (`callPopupEmailTemplateReady`): the editor only offers active + approved templates, but a template can change
  after it was chosen, and Postmark would otherwise still hold the old body.
- **Queued through `email archive`, in the popup email's row shape** — not `commonService.createEmailArchiveDocument`,
  which looks the template up by alias (`where templatealias ==`) and can pick a different doc with the same alias.
  The popup path is proven in production (8 popup emails delivered, 7–9 Dec). Row: `broadcastname` "Workshop
  Enrolled", `type` "workshopenrolled", metadata {workshopid, enrolledid}. The archive sender skips delivery-held
  profiles itself, as the old enrolment mail relied on.
- **Variable filling reuses `callPopupEmailModel`** (nesting for dotted names, `{{name}}` in a static text becomes the
  person's name) so the two senders cannot drift.
- **The settings doc is keyed by the workshopconfiguration DOC id** (`workshopSnap.id`), not `docid`, because that is
  the id the editor writes under.
- **WhatsApp, Slack and Customer.io are untouched.**
- **The old Subject / Description / Live call text boxes were removed from the screen** — only this function read
  them (the EiFlix apps never did), so leaving them would invite "I typed a subject, why no email?". Their stored
  values are kept: the form group still loads them and Save Settings writes them back. The section's rail dot now
  means "a template is chosen". The help entry for the old fields says nothing reads them.

## Files
- cloud-function (uncommitted, operator commits + deploys): `functions/components/workshop.js` — new
  `enrolmentEmailModel`, `queueEnrolmentEmail`; the fixed-mail block of `workshopenrolledwatti` replaced.
  New `functions/test/unit/workshop-enrolment-email.test.js` (14 cases; the folder is gitignored, local only).
- starlabs-angular (uncommitted, operator commits): settings `workshop-settingsv2.component.html/.ts/.css`,
  `workshop-configurationv2/wc2-help.ts`. New hook `ws-mail-enrol-note`.
- hub: `workshops/workshop-mail-enrol-note.spec.ts` (WME-01..03), gated by the new hook. WME-03 (Save Settings writes
  the hidden old texts back unchanged) added later; written, not run (operator: "dont run").
- hub: `workshops/workshop-enrol-email.spec.ts` (WEE-01..03) — the whole chain: template chosen in Settings → person
  enrolled in the dashboard's Enroll dialog → the REAL `workshopenrolledwatti` run in the test process on the
  document the app wrote → the `email archive` row. Written + static checks only (--list, every hook exists,
  readiness 2,112 present; type-check with the app's compiler, 0 errors — an earlier `npx tsc` in the hub was a no-op,
  the hub has no TypeScript); NOT run yet. Hub pushed `6cf8cd0` (with WME-03).

## Why the e2e runs the trigger in the test process (not in the emulator)
- Exporting it from the emulator's functions entry would make every workshops spec that writes an 'enrolled'
  document fire it, and its last step posts to WATI's live host — never allowed from tests.
- The hub already records that the functions emulator does not deliver create triggers on collections whose names
  contain spaces (`queue stage log`, `bulk invitation`); `workshop participant enrolled` is the same kind.
- So WEE loads `components/workshop.js` from the CF checkout ($CF_PATH, default the hub's link = what CI clones) and
  calls `.run({data: <the app's snapshot>})` against the emulator. WATI stays unreachable twice over: p2 is on
  delivery hold (the trigger returns before the WhatsApp post; the email is queued before that) and the checkout's
  axios.post is a recorder. Both are asserted. A CF-ahead guard skips the file until the checkout has the change, so
  CI (CF `development`) skips it until the operator merges the cloud-function change.

## Before deploying the function (operator)
Choose an Email template on every workshop that should keep sending an enrolment email — today none has one, so
right after the deploy no enrolment email goes out anywhere.

## First CI run (2026-12-10, run 48530104264) and the fix
- 369 passed, 1 failed file: WEE. Every WEE assertion passed (the in-process trigger wrote / did not write the row
  as expected); WEE-01/02 failed only on the console guard — 3x "Cannot read properties of undefined (reading '0')"
  from the workshop dashboard's recalculation.
- Cause: the WEE workshop was a copy of W_INACTIVE, which has no challenges; the Enroll dialog writes
  `challenges: null` on the person's participant workshop and the dashboard indexes challenges unguarded
  (`workshop-dashboard.component.ts:767` `this.workshopData?.challenges[...]`, engine `participant.challenges[...]`).
- Test fix (hub `a18b38d`): the WEE workshop takes W_DASH's challenges. The app weakness (a challenge-less workshop
  with an enrolment crashes the dashboard) is left for the operator — not part of this change.
- EDQ 25/25, EKD 15/15, WME 3/3 passed on that first CI run.
