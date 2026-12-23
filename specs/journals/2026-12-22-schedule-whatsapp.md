# Schedule a WhatsApp message — WATI keeps the schedule (2026-12-22)

Plan: `specs/plans/2026-12-22-schedule-whatsapp.md`. Mockup: `2026-12-22-send-whatsapp-dialog/mockup-schedule.html` (approved).
Asked for: a schedule like the operator's `campaign wati` tool, an own broadcast name, the scheduled ones visible, and gone once sent.

## What was built
- **Send WhatsApp dialog:** "Schedule" beside "Send now". A strip with quick times, date, time and the broadcast name in WATI.
- **"Scheduled (n)" button and list:** in that dialog, and in the workshop dashboard's Communication dialog, because the Send dialog only opens
  after people are chosen. Cancel, Refresh. A message leaves the list at its time.
- **Cloud function:** no new one. `workshopprogressmessage` got the type `whatsapp-schedule` (create, cancel).
- **No collection.** The list is read from WATI by the app.

## Built twice
Round 1 kept a note of each message in a new collection, written by the function. The operator asked what it was for, and whether it was possible without. It
is: `campaign wati` reads the list from WATI too. Claude had first said that without it one would have to open WATI to see or cancel; that was wrong.
The collection paid for Change time, "by whom" and a hard stop against double requests. The operator chose without.
**Lesson:** a new collection is the operator's decision. Name it, say what it buys, and ask before building.

## Why it is like this
- **Scheduling through the function, reading without it** (operator). It fits: whatever changes something keeps the key, the hold check and a log on the
  server, and goes on when the dialog is closed; reading is what the dialog already does for the templates.
- **The list is what stops a second send,** now that no document id does. Same name and same minute: refused. Not readable: nothing is scheduled.
- **Three answers, not two.** WATI can take a minute for 130 people, and the answer can get lost. No answer is never "failed", because a second try could
  send it twice: the list is asked three times, then the screen says it may still go out, and the filled-in message is gone from the dialog (it is under Recent).
- **Everyone or nobody.** With a list in parts and one refused, a second try would reach the first parts twice. So they come out again.
- **What was done here is remembered until WATI's list has caught up,** in the page only: a new message shows at once, a cancelled one is gone at once. Matched by name
  and minute, since it is not documented that WATI's list uses the id the schedule call answered with.
- **WATI sends at once when the time is in the past,** so the function refuses anything under 2 minutes away (the app: 5).
- **Status words are not documented,** so the time decides and only words like "cancelled" or "failed" take a broadcast out. Better one too many than one that
  nobody sees.
- Writing a half-typed date back into its own `<input type="date">` empties it: the box is given only its start value (round 1).

## What the review of the second version found (all fixed)
Two could send twice. **(1)** A cancelled message was hidden by name and minute for good, and with it a new one of the same name: now by id, by name only when WATI's list
never showed it, and for 10 minutes. **(2)** The dialog can be closed while a message is on its way; opened again, the same message could be handed
over once more: the service now knows what is on its way, and keeps a lost answer for 10 minutes. **(3)** A cancel that ran past the message's time read "not in the list" as
cancelled. **(4)** Function: a failed read of the holds or the settings was answered as "may still go out", and could leave the first part of a long list in WATI. **(5)** A message
cancelled by someone else stayed in the list until its time.
Left open: two people handing over the same message within the same minute. Only something shared on our side could stop that.

## How often the function runs (asked by the operator)
Once per scheduled message, once per cancel, never for the list and not when WATI sends. It runs as long as WATI takes to accept: 20 to 60 s for 130
people in the production logs, so an estimated 2 to 10 s for 10 and 40 s to 2 min for 250 (two requests).

## Not known until the first real try
1. Does the browser get WATI's list? The template list on the same server works that way; the v3 address was never called from a browser. If not, the screen says "WATI's list could
   not be read" and schedules nothing. Way out: read it through the same function.
2. Does a waiting broadcast show in the list, and is its id the one that cancels? `campaign wati` does it so; its tests use a made-up WATI.
3. Does cancelling work at all.

## To go live
1. StarLabs (redesign and schedule together): push, CI, release.
2. Right after: deploy `workshopprogressmessage` (true counts and schedule). Until then Schedule says "Scheduling is not switched on yet."
3. Schedule one message to yourself, see it in the list and in WATI, press Refresh after ten minutes (from then on WATI's list alone counts), cancel it, see it gone in WATI. Then one that arrives.
The operator deploys the function first after all (2026-12-22), to try it from localhost:4200. Until StarLabs is released the live screen shows a fully refused batch as both sent and failed; nothing else changes.
No Firestore rule. StarLabs first, because the StarLabs that is live today shows a fully refused batch as sent AND failed with the new function
(`2026-12-22-whatsapp-send-result.md`).

## Evening: the button on /workshops

One component, three places. The header it sits in sets its height, its side and the gap through CSS variables (`--wsc-*`), because the
panel hangs under the header and each header is built differently. The number comes straight from WATI; the function is not called for it.
The access rule is ours, not the operator's: without it anyone who can open /workshops could cancel a message. Told the operator.
