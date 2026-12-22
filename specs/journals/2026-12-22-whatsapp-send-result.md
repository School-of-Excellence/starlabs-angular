# Send WhatsApp: true counts, and a new dialog (2026-12-22)

Plan: `specs/plans/2026-12-22-whatsapp-send-result.md` (approved). Mockup of the new dialog:
`specs/journals/2026-12-22-send-whatsapp-dialog/mockup.html` (waiting for approval).

## What was wrong
- WATI answers 200 with `result: true` even when it refused people, and the function counted everyone as sent. Real refusals are texts
  (`contact#39: BSUID '…' not found`), so a person is found by the quoted text, never by the number after `contact#`.
- The screens read `successCount || chunk.length`: 0 sent became "everyone sent".
- **Participant Intelligence sent no `profileid`, so people on delivery hold were messaged from there.** One line in the recipient.
- The template list offered every status that was not DELETED, and pins came from the browser's own old copy.

## Decisions
- One reading of the answer for all screens: `New-Workshop/whatsapp-send-result.ts`; the result window works out its own last line
  (`complete()` takes no status any more). Why: four copies of the same loop had drifted into the same bug.
- One reading of templates: `New-Workshop/wati-template.ts`, used by the workshop configuration too.
- `workshopprogressmessagev2` deleted: nothing called it and it skipped the delivery hold.
- **Release order: hub spec, then the app, then the function.** The old app shows a fully refused batch as sent AND failed.
- Too long a message stays a warning, as today. Blocking on 950 bytes would stop Hindi or Tamil texts WhatsApp accepts (it counts
  characters, we count bytes).

## State
- Cloud function committed, not pushed: `b8261c0` (v2 removed), `a2908e7` (true counts). Jest 194 passed. Not deployed.
- StarLabs side built, not committed (the operator's git). Type check clean, the 8 shared-logic checks pass. Not tried in a running app.
- Hub spec not written: every case goes through the dialog, and the dialog is being redesigned. **StarLabs must not be pushed before
  that spec is on hub main**, or the readiness gate blocks on the new `wpd-` / `sen-` hooks.
- For the redesign: old hub cases use `mat-select[formcontrolname="templateName"]` (`pickWatiTemplate`), and expect Send to go out on
  one click (WDC-14, new-users-profile, ED2-12). They need to work with both the old and the new dialog.
- `workshopprogressmessage` has no sign-in check: anyone with its address could send. Told the operator; needs its own plan.
- Campaign send (`sendWatiBroadCast`) has the same counting mistake; the same helper would fix it.

## Later the same day: the dialog itself (redesign built)

Mockup `2026-12-22-send-whatsapp-dialog/mockup.html`, approved with one change: the preview is WhatsApp on an **iPhone**, not Android. The
built phone is in `mockup-schedule.html`; the first mockup still shows the old one.

- **One way to open it:** `SendmessagesComponent.open(dialog, people)`, 90% x 80%. The list handed to it is the list that is sent
  (`whatsapp-people.ts`), so "6 people will get this" can't differ from the send. Six screens use it.
- **Why Send asks again:** a send can't be taken back. The second click of a double click does not count as the answer.
- **Why Escape sometimes does nothing:** it closes only when nothing typed would be lost.
- **People on hold are still in the request.** The function holds them back and counts them; the dialog only shows them beforehand. If the
  dialog dropped them, someone put on hold a minute later would still get the message.
- The Email button on `/engagementdashboard` opens this WhatsApp dialog. It always did; the title now says so. Not changed.

### What went wrong: the trial reached production
The local "emulator" app (4201) sends its data to the emulator, but its senders import `environment.development`, which on this Mac is
production. Two trial sends (15:35 and 15:36 IST, 8 made-up people each, numbers 90000000xx) went to the real `workshopprogressmessage`
and from there to the real WATI. WATI answered 400 both times (the made-up template does not exist there), so nothing was accepted. Found by reading the console,
confirmed in the function's log. After that every address outside the Mac was blocked in the page, and nothing was sent again.
**Rule:** never press a send button in the running app, whatever the port. A comment in the hub said that URL is empty on the emulator;
corrected.

### Tests
Hub `2cfcfa4` on main: `whatsapp-send-result.spec.ts` (WSR-01..09, written and type-checked, not run). WDC-07/14, WS-63 and ED2-11/12 now
work on the old and the new dialog, so they hold before and after the push. Readiness on the uncommitted files: MATCHED. Node: 19 unit
checks pass; ngc clean.
**Not seen in the real app:** the result window with a mixed answer (sent + failed + on hold); it is covered by unit checks and WSR-04.

## Evening: the send inside the dialog

Operator, on the old popup: "can we show the progress in the same dialog with the same UI UX". Mockup approved, built.

- **Why the dialog sends itself:** seven screens each had a copy of the batch loop, and each new state had to be added seven times. Now one.
- **Why "Not confirmed" is not "Failed":** calling a lost answer "failed" invites sending it twice. The function answers 500 with everyone
  counted as failed also when WATI itself was silent; it passes on WATI's status (`errorStatus`), so the app can tell the two apart. The first
  version could not, the review found it.
- **Why the request ends after 5 minutes:** scheduling raised the function's limit to 30 minutes, and a silent WATI would have kept the dialog shut that long.
- **People known to be on hold are no longer in the request** (changes the decision above). The function still checks, so someone put on hold
  after opening is held back and named. The dialog now also reads holds on new users, not only on profiles.
- **Correction:** the function does return who was on hold (`heldProfileIds`). Said the opposite before.

Tried in the local app with 243 people and a made-up WATI, everything outside this Mac blocked: two requests, Stop, refused, no answer, WATI silent, on
hold, all sent, another message, Escape and a click outside, 390 px. Unit checks 11 of 11, ngc clean. Hub `3d8e5f8`: WSR-04/05/08 rewritten, WSR-10..12
new (written, not run). **Hub and StarLabs belong together: the spec file is skipped until StarLabs is pushed.**
