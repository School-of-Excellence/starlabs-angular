> **Approved 2026-12-18** (operator: "yes go ahead, comms suite ok, i'll deploy"). Built as described in specs/journals/2026-12-18-postmark-eiflix-server.md Round 5.

# Plan — Postmark template failures: show the reason, allow retry

Status: presented 2026-12-18, operator said "remind me later". Open questions: include item 7? OK to add specs to the
comms suite (not workshops)?

## A. Cloud function `createPostMarkEmailTemplate` (communication.js ~2913) — the only function changed
1. On a Postmark refusal: write Postmark's reason + time onto the template (`postmarkerror`, `postmarkerrorat`) and
   undo the approval (templatevalidated false, templatestatus back to the previous value) so Approve shows again.
2. Update path with no Postmark id → create instead (unsticks Edit → Approve; e.g. "BTC Enrollment Confirmation").
3. Move the server lookup inside the Approve branches: an unknown server becomes a recorded reason, and ordinary edits
   stop throwing "Invalid server name".
4. Success clears any old reason.

## B. Email templates screen (`Communication Center/create-email-template` only)
5. Plain-words reason on the row and in the preview (hooks `cet-postmark-error`, `cet-postmark-error-2`).
6. After Approve, wait up to ~30 s for Postmark's answer instead of saying "approved" at once (list uses getDocs).
7. (optional) Block Save when the HTML has a `<link … stylesheet>`.

## Blast radius notes
- Accepted templates: unchanged. Non-approve saves: unchanged (fewer error logs).
- ⚠️ A live template whose UPDATE fails now stays Pending (enrolment emails using it pause) instead of silently
  going back to "approved" with the old Postmark copy.
- postmarkstatus untouched on failure → Mail template picker / send screens unaffected. Own-write re-trigger exits
  (no approval change) → no loop.
- CF path can't run in the emulator (trigger not delivered; CN-13 skips) → verify on production.
- Rollout: commit CF (exclude the other person's sendBatchEmailTest hunk) → operator deploys
  `functions:createPostMarkEmailTemplate` → screen + comms e2e → hub push → operator pushes StarLabs.

## Added 2026-12-18 (operator asked "can we show these issues in the front end, and how")
Front-end-only layers, usable before the cloud function change:
- L1 Before Save: check the HTML for known Postmark refusals (`<link … stylesheet>`, `{{` without `}}`,
  `{{#each}}` without `{{/each}}`) and block Save with a plain message under the HTML box. (= item 7, widened)
- L2 True state in the list: "In Postmark" only when the template has a Postmark id; "Not in Postmark" when it is
  approved without one (would surface the 77 stuck templates at once), with a "Send to Postmark again" button
  (writes approval off with status created, then on — the reset done by hand for BTC Confirmation). After Approve,
  wait up to ~1 min for the Postmark id instead of saying "approved" at once.
- L3 Postmark's actual reason: needs Part A (cloud function records it); the screen shows it in plain words.
Operator offered a plain HTML/CSS mockup before building.
