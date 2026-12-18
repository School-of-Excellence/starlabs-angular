# 2026-12-18 — "EiFlix Workshop" Postmark server missing from the Email templates screen

## Report
The Server dropdown on `/email-templates` lists POSTMARK_STARLABS_V1..V6. The Postmark account has six servers
(EiFlix Workshop, Starlabs, Starlabs-Test, Starlabs-v2, Starlabs-v3, Starlabs-v4); EiFlix Workshop "is not showing".

## What we found (all read-only)
- The dropdown shows **key names** from the server list document, not Postmark server names. A template's chosen
  name is looked up in the cloud function's `postmarkSecrets` (service.js); an unknown name fails with
  "Invalid server name".
- **V6 is in the list but has nothing behind it:** no Secret Manager key on production or starlabs-test, and no
  entry in `postmarkSecrets`. The one production template on V6 ("winning saturday", doc `FJDpbZRxzd`) is approved
  in StarLabs but was never created in Postmark.
- **Key → server, checked in Postmark (operator asked for a check, not a guess).** Each StarLabs template stores its
  Postmark template id; we matched those ids against every server's template list in Postmark:
  | Key | Postmark server |
  |---|---|
  | V1 | Starlabs |
  | V2 | Starlabs-v2 |
  | V3 | Starlabs-v3 |
  | V4 | Starlabs-v4 |
  | V5 | **not in this Postmark account** (none of its template ids exist on the six servers; it does send: 153 completed, from fulfillment@antanoharini.com) |
  | V6 | nothing yet → EiFlix Workshop |
  EiFlix Workshop has **0 templates** and has never sent: no StarLabs key points at it. So the only unused server
  and the only empty key name line up, matching the operator's "V6 is EiFlix Workshop".
- "Never been used" on Starlabs-v3 in the Postmark list only means no sends in the last 30 days (the page says
  statistics cover 30 days); V3 has 126 templates.

## Fix
- Cloud function `functions/components/service.js`: declare `POSTMARK_STARLABS_V6` and add it to
  `postmarkSecrets`, the same pattern as V5 (`63ed468`). Note in `deploy-functions.yml` updated to V1..V6.
- No StarLabs change: V6 is already in the dropdown.
- Only three functions pick a server by name and bind every key: `sendBatchEmailTest`, `sendBatchEmail`,
  `createPostMarkEmailTemplate`. Functions bound to V1 only (sign-up OTP, workshop progress, wishlist) are untouched.

## Why the operator does the rest
- The key value is a Postmark server token: the operator stores it (`firebase functions:secrets:set`).
  Every project those three functions deploy to needs the key first, or the deploy stops — hence starlabs-test too,
  with the Starlabs-Test token so test sends never reach EiFlix's server. Staging has no Secret Manager enabled.
- The emulator is unaffected: its `.secret.local` carries no Postmark keys at all; a missing key reads as empty and
  the server is simply left out of the map. The functions manifest does not record keys.
- "winning saturday" cannot be resent from the screen: Approve only creates a template when it moves from
  not-approved to approved; Edit → Approve takes the update path, which needs a Postmark id it never got. Set it back
  to not-approved in the Firebase console, then Approve again (or create a fresh template on V6).

## Pending
- Operator: store the key (production + starlabs-test), say "commit", deploy the three functions, unstick the template.
- Verify: the three functions show 7 keys; the template gets a Postmark id; EiFlix Workshop lists it and shows a send.
- Optional: show Postmark server names in the dropdown instead of key names (needs a screen change + e2e). V5's
  server name is unknown (another Postmark account).
- `communication.js:49` comment still says "bind all six" (left alone: that file holds someone else's uncommitted edit).

## Round 2 — V6 live; "BTC Confirmation" missing from the workshop Mail template picker
- Operator stored the V6 key (production + starlabs-test, 10:43/10:44 UTC), I committed `f74d78f` on cloud function
  `nanda-development` (manifest-check green; `development` not moved), operator deployed the three functions
  (10:52 UTC, all ACTIVE with 7 keys, V6 version 1).
- The workshop config's Mail template picker only lists templates with `active == true` and Postmark status approved
  (`workshop-settingsv2.component.ts:1251`, `mail-template-map.ts:70`). Only the cloud function sets those, after
  Postmark accepts the template.
- "BTC Confirmation" (V6, `V3R4AaVX8OOpkeOderUB`): Approve at 10:59:51 reached EiFlix Workshop (so the key works) and
  Postmark answered 422 "The 'HtmlBody' could not be parsed." Checked in Postmark's own editor on Starlabs-Test
  (content loaded into an existing test template's editor, never saved, tab discarded): the error is
  **"<link> tags are not allowed to reference external stylesheets in templates"** — the Google Fonts `<link>` in
  the head. With that one line removed the full template shows no errors.
- "BTC Enrollment Confirmation" (V2, same HTML) failed differently: it was edited before it ever reached Postmark, so
  Approve took the update path with no Postmark id → "TemplateId not valid".
- Hidden parts: the function only logs the Postmark error, so the Email templates screen shows the template as
  approved; and a template that never reached Postmark can't be retried from the screen (Edit → Approve always takes
  the update path). Only a new template (or a console reset) gets the create path.

## Round 3 — "BTC Confirmation" unstuck (operator-approved production write)
- The operator had already removed the Google Fonts `<link>` and pressed Approve twice (11:21, 11:23 UTC); both took
  the update path with no Postmark id → "TemplateId not valid". No routed screen can reset the approval mark (the old
  Communication screen's validate toggle is unrouted).
- With the operator's explicit OK (production is otherwise read-only for Claude) I flipped `templatevalidated` on
  `email templates/V3R4AaVX8OOpkeOderUB` false (11:25:51) then true (11:25:59) — nothing else written. The function
  took the create path: Postmark template **49035303** on EiFlix Workshop, doc now active + approved, so it is in the
  workshop Mail template picker. EiFlix Workshop now lists 2 templates (49035303, and 49035300 "WC_Temp1" from 10:54).
- Still stuck the same way: "BTC Enrollment Confirmation" (V2) and "winning saturday" (V6).
- The code fix (record Postmark's reason, allow retry, show it on screen) is a draft plan, parked at the operator's
  request: `~/.claude/plans/2026-12-18-postmark-template-errors.md`.
- Read-only sweep (production, type email, not deleted): **77 templates are approved in StarLabs but never reached
  Postmark** (validated, no Postmark id, pending, inactive) — oldest 2026-04-08, newest today. 15 are category
  Workshop (so missing from the workshop Mail template picker); 4 of those 77 still carry a `<link>` stylesheet
  (WorkshopEnrolledMessageEvergreen, WHworkshopEnrollment, WH_Enrollment_Auto, BTC Enrollment Confirmation). Reasons
  for the older ones are past log retention. Strengthens the case for the parked plan (record the reason, allow retry).

## Round 4 — front-end mockup for the parked plan
- Operator asked whether these failures can be shown in the front end, and how; three layers proposed (Save-time
  HTML check, real Postmark state in the list with Send again, Postmark's reason via the cloud function).
- Mockup for sign-off: `specs/journals/2026-12-18-postmark-template-errors/template-status-mockup.html` (Email
  templates screen palette, all classes `etp-*`, no Bootstrap names, no field names in UI text).
- Note for the build: comms `templates.spec.ts` asserts the "Approved" chip for a seeded validated template with no
  Postmark id — Layer 2 would show "Not in Postmark" there, so that spec changes with the screen.
- Cloud function merge request: already done by someone at 11:26 (`development` = `nanda-development` = `bff6afd`,
  includes `f74d78f`); its starlabs-test deploy failed on the known missing GitHub login secret.

## Round 5 — built: Postmark status on the Email templates screen
Operator approved the mockup, the plan, comms-suite e2e, and will deploy the function. Same function, no new one.

**Cloud function** (`createPostMarkEmailTemplate`, commit `199fb50` on cloud-function `nanda-development`, not pushed):
- Acts only on an approval (validated off→on, status created). Refusal or unconnected server → saves
  `postmarkerror` + `postmarkerrorat` and undoes the approval (status back to the previous one), so Approve works again.
  WHY undo: a "validated" flag that Postmark never honoured is exactly what hid the 77; and the next Approve must be a
  real off→on change for the trigger to fire.
- "Update" approve with no Postmark id → create (ends the "TemplateId not valid" trap).
- Success clears the reason and stamps `postmarksyncedat`. WHY: an update approve already has an id, so the screen
  can't tell "done" from the id; it waits for a stamp newer than its own `approvedDate` (both server times).
- The server lookup moved inside the approval path (it used to throw "Invalid server name" on every edit).
- Checked locally against a fake Postmark: 9 paths (create ok/refused, no server, update→create, update ok/refused,
  plain edit, its own revert write, non-email) behave as planned. The emulator doesn't load communication.js.
- Left unstaged: someone's `minInstances` hunk on sendBatchEmailTest + user_registration.js.

**Screen** (`create-email-template`, operator commits): pure rules in `create-email-template.postmark.ts`
(+ unit spec, 21 cases). Status: In Postmark / Sending… / Not in Postmark (+ Send again) / Postmark refused it
(+ plain reason, Edit to fix) / Waiting for approval / Draft. Strip + Needs fixing filter (deleted left out). After
Approve/Send again: live watch for up to 60 s. Save check blocks only certain refusals (stylesheet `<link>`, open
`{{`, open `{{#each}}`). Editing a refused template clears the old reason. Dev build compiled clean.

**Surprise:** the operator tried Send again on BTC Enrollment Confirmation from 4200 (production) before the deploy.
The old function retried (log 11:59:19, Postmark 422 "HtmlBody could not be parsed" — its Google Fonts `<link>`), but
saved nothing, so the screen correctly timed out with "hasn't confirmed". After the deploy the same click shows the
reason. Also: an approved-but-missing row inherited the green approved-row hover; given its own hover.

**e2e** (hub `ac4d999`): `comms/template-postmark-status.spec.ts` PMS-01..06 + 4 seeded templates; CN-02 made neutral
on the chip wording (the hub-ahead guard runs old files against every branch). All 100 cet hooks referenced literally.
Not run locally (operator runs CI).

**Pending:** operator deploys `createPostMarkEmailTemplate` (production), pushes the screen; then fix BTC Enrollment
Confirmation (remove the `<link>`), and use the strip to work through the other stuck templates.
