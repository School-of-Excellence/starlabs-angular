# Plan — EiFlix Workshop emails sent from eiflix@antanoharini.com (approved 2026-12-19)

**Why:** automatic workshop emails were always sent from `starlabs@excellenceinstallation.com`, so participants of
EiFlix workshops saw "Team Antano & Harini" and their replies went to `tech@soexcellence.com` (the Reply-To Postmark
keeps on that sender). Operator chose option 1: send them from `eiflix@antanoharini.com` ("Team EiFlix", replies to
`eiflix@antanoharini.com`), and chose the rule **by the template's Postmark server**.

**Change (cloud-function `functions/components/workshop.js` only):**
- `workshopEmailFrom(templateDoc)`: `POSTMARK_STARLABS_V6` (EiFlix Workshop) → `eiflix@antanoharini.com`; anything
  else → `starlabs@excellenceinstallation.com`.
- Used by both automatic workshop senders: the enrolment email (`queueEnrolmentEmail`, run by
  `workshopenrolledwatti`) and the call / video / offer popup email (`sendCallPopupEmail`, run by
  `claimWorkshopCallPopup`). The `email archive` row records the real sender.
- Not touched: hand sends (the Send screen's From), appointment / queue / registration emails, the archive sender
  (`communication.js`), Postmark settings.

**Effect on 2026-12-19 data:** the 7-Day A&H Breakthrough Challenge enrolment email (BTC Confirmation, on V6)
switches; the two inactive Winning Heart workshops (WH templates on V2) do not.

**Tests:** local jest (`functions/test/unit`, gitignored) — enrolment + popup, EiFlix and other-server cases,
odd server names; the new cases fail on the old code. Hub WEE-04 (workshops suite), self-skipping until CI's
cloud-function checkout has the change; WEE-01 asserts the StarLabs sender as the negative control.

**Deploy (operator):** `workshopenrolledwatti`, `claimWorkshopCallPopup`.
