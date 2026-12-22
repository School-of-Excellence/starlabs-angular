# Plan: Send WhatsApp tells the truth about who got it (2026-12-22)

Operator: "yes fix all three, plan first"; then "yes delete v2, and show marketing templates with label".
Approved by the operator on 2026-12-22 ("yes approved, go ahead and commit the cloud function changes").

## Facts (checked)
- One function sends for every screen: `workshopprogressmessage` (`communication.js`). It answers "all sent" whatever WATI says.
- Production log, 30 days: 172 batches, 2 with one refused person, both shown as sent. WATI's answer is always
  `{ result: true, errors: { error: '', invalidWhatsappNumbers: [], invalidCustomParameters: [] } }`; the refusals were text:
  "contact#39: BSUID '<exactly what we sent as number>' not found" (an email address typed into the phone field).
- Result window, 4 live senders: `communication-senders.service.ts` (workshop dashboard, Engagement dashboard v2),
  `newusersprofile`, `participants-analytics`, `participant-intelligence`. Short message only: `engagement-dashboard`,
  `manage-recommended-playlist`. `workshop-dashboardv2` is dead code: left alone.
- **Participant Intelligence sends no `profileid`, so people on delivery hold ARE messaged from there.** The 2026-10-13 change
  missed it (the file landed a day later).

## 0. Done
`workshopprogressmessagev2` removed from the code (not committed). Unit tests 183 passed. Production delete: operator.

## A. Cloud function (`workshopprogressmessage`, WhatsApp part only)
- New `functions/components/wati-answer.js`, pure: `readWatiAnswer(body, people)`; `people` = the sent participants in order.
  - Each person is identified by index in the list. Match the quoted text first (ignore case and a leading `+`), then digit
    runs of 8+ on both sides, never the number after `contact#`. One refused number = everyone in the batch with that number.
  - An entry that matches nobody = one failed person without a name, with WATI's text.
  - `result: false`, or `errors.error` with text and both lists empty = the batch failed, with WATI's text.
  - v2 endpoint shape (`receivers[].isValidWhatsAppNumber` / `errors`) from WATI's docs.
  - `reason` is always a short string. sent = people - failed, never below 0. Unknown shape = as today, and logged.
- The answer carries the true `successCount` / `failureCount` + `watiErrors` only (not `errors` too: the window would list twice).
- The 500 stays a 500.

## B. Result window and senders
- `successCount ?? chunk.length` in the 4 senders; add up `heldCount`; "On hold" box when above 0.
- Final text decided once, in the window: all sent / "X sent, Y failed, Z on hold" / nobody sent, all on hold /
  "Cancelled: X sent, ... N not sent".
- On an HTTP error: use the held and failed counts and WATI's text from the answer when present.
- Participant Intelligence sends `profileid`.
- The two short-message screens add "On hold: N".

## C. Template list
- Approved only (case ignored), one per name (newest), Utility and Marketing, each with its own label.
- Pins: kept in storage, shown only when in the list, and the list's version is used.
- Send refuses a template that is not in the current list; after Refresh a selection that is gone is cleared.
- Every variable gets a box, also those in the header or a button (existing `watiTemplateParams`): Marketing uses them more.

## Tests (written, not run locally; CI runs them)
- Hub: new `workshops/whatsapp-send-result.spec.ts`, own stubs, `wpd-` hooks as literals in that file. Old specs untouched.
- Jest for `readWatiAnswer`: local only, `functions/test` is gitignored.
- CI runs three suites: workshops, profiles, modes.

## Order
1. Hub spec to main (else the gate blocks the app). 2. App pushed, CI, released. 3. Then deploy only
`workshopprogressmessage`: the old app with the new function shows a fully refused batch as sent AND failed (open tabs: reload).
- `wati-answer.js` must be committed together with the function. Other people's edits in `communication.js` and
  `user_registration.js` are not committed.

## Not in this plan
- "Sent" = WATI accepted it. A message WhatsApp drops later is not known at that moment.
- The campaign send (`sendWatiBroadCast`) miscounts the same text refusals: separate fix, can use the same helper.
- Preview of header, image and buttons in the dialog.
- `workshopprogressmessage` has no sign-in check.

## Changed later the same day: no second window (approved: "mockup approved, go ahead and build it")
Replaces B. Mockup `specs/journals/2026-12-22-send-whatsapp-dialog/mockup-progress.html`.
- The Send WhatsApp dialog sends by itself and shows how it goes (`sen-run*`). `whatsapp-progress-dialog.component.ts` (`wpd-*`) and the copied batch
  senders in seven screens are gone; a screen only calls `SendmessagesComponent.open(dialog, people)`. Rules: `whatsapp-send.ts`.
- 200 people a request; the numbers move after each; Stop holds back the rest. The dialog can't be closed while it sends.
- At the end: who did not get it, with number and reason (also who is on hold), Close, or Send another message to the same people.
- **Not confirmed** = no answer came back, from the function or from WATI. They may have it.
- No function change, no deploy for this.
