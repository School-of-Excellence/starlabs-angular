# 2026-12-16 — Book Appointment crashed on a missing deliverable

## What was reported
Production (`star-labs`), booking an appointment for a participant:
`TypeError: Cannot read properties of undefined (reading 'data')`, chunk-WVWJ3GMW.js:1:15475.

## Cause
That position in the deployed chunk is `deliverable.data()["deliveryref"]` in
`book-appointment.component.ts` `getMyAppointment`. The participant's `participantdeliverysequence` lists an
appointment activity, but its `sequenceref` is not among the deliverables the screen loaded (`profileid` = the
participant, `type` = appointment, and `status` = ready for non-A&H users). One bad entry threw, so no product or
appointment was listed and the "Getting Appointments..." spinner never closed.

## Change
- `appointmentsFor()` (new, taken out of the loop) leaves such an entry out, warns with its path, counts it.
- A&H roles see "N appointment(s) can't be booked: the delivery record is missing" under the product.
- `getMyAppointment` closes the spinner in a `finally`, so a failed read no longer locks the page.

**Why leave it out instead of listing it:** `createJourneyRecord` runs after the booking batch commits and does
`updateDoc` on that deliverable. On a deleted one it would fail after the appointment was already created.

**Revert:** the three files under `src/app/Scheduling/book-appointment/` (component .ts, .html, .spec.ts).

## How the data broke (production read-only, Firestore point-in-time reads)
Participant `eFaO9i1BeTuoH39VKnnd`, product `XPQULLj7fGcSQKwTETsl`. Times IST, 10 Dec:
- 13:23:24 two appointments (CTD Implementation #2 `XXjVP2JLOmPonqr43Kti`, CTD Review `zhn5UCeDHQdeDmjUbmqf`) were
  removed: both deliverables deleted and the sequence saved without them (15 items to 13). That save was correct.
- 13:27:35 CTD Diagnostics was booked (`appointments/W8Tv1nFGvD1oVENluIcQ`).
- 13:27:36 the sequence went back to 15 items, the two deleted ones included.

`AppointmentBookingService.createJourneyRecord` writes back `target.participantdelivery.products`, the copy read when
the participant was picked, not the current one. Any change made to the sequence in between is undone by a booking.

Scan of all active products: this is the only participant whose A&H booking screen crashes. One other
(`yxWw8gyyqnDSYC1HOUqB`) has two entries marked ready whose deliverables are not ready; that only hits self-booking.

## Production data fix (operator-approved, 2026-12-16 12:29 IST)
One write on `participantdeliverysequence/eFaO9i1BeTuoH39VKnnd`: removed the two dead entries from product
`XPQULLj7fGcSQKwTETsl` (15 items to 13). Nothing else in the document changed. A rescan of all active products found
no participant left with this crash.

**Revert:** put both entries back after `wMqtfWepGGIX3N52Npr4`, in this order, each with `type: "appointment"`,
`status: null`, `description: null`: `deliverables/XXjVP2JLOmPonqr43Kti` (label "CTD Implementation"), then
`deliverables/zhn5UCeDHQdeDmjUbmqf` (label "CTD Review"). The crash comes back until the code fix is released.

## Pending
- `createJourneyRecord` still overwrites with the old copy. It should re-read the sequence before writing.
- See the delivery plan section below.

## Second report the same day: the delivery plan would not save
`/participant delivery sequence` for the same participant: "Update Delivery Plan" kept loading and threw
`Cannot set properties of undefined (setting 'status')`.

**Cause.** `submitJourney` walks every product, cancelled ones too. Two cancelled products
(`NP655NA82xfU5swTW7j6`, `Mi9xfAsHAUzTEvzrOZC9`) list 18 deliverables that no longer exist, so the loop threw
before the list was saved and `loading` never went off. (The first version of this journal called these 18 unexplained
and harmless. They are harmless for booking, not for this screen.)

**How the 18 went missing.** Same root as above. The booking on 10 Dec put two dead entries back in the active
product. On 15 Dec this screen was saved at about 19:41 and 19:43: each save deleted its 9 removed deliverables first;
the product updates went through, the list was never written. A crash on those two dead entries fits this exactly, but
no console log from that day confirms it.

**Failed saves leave things behind.** Five CTD Review deliverables on the active product, not in any list, one per
attempt on 16 Dec: `PGi2jBirU2UenRLqbu6A`, `la9zLpL5Fl3NbjJt91rB`, `grYP0YT5Hp7bkBLWumjR`, `PvHcRbb7dnIVO9viKEo2`,
`qVstW6jbCOl5avuM6Lkj`. Another 26 unlisted ones on `NP655NA82xfU5swTW7j6` come from it being initiated three times.

**Change** (`participant-delivery-sequence.component.ts`):
- `dropMissingDeliverables()` after loading leaves out entries with no record (console warning); the next save cleans
  the stored list. It also keeps a cancelled product with such entries from breaking the page when opened.
- The save is one `writeBatch`: deletes, product updates, deliverables and the list all land or none do. Largest save
  today is about 220 writes.
- A failed save says so and stops loading; a second click while saving is ignored.

**Why a batch and not just a null check:** with only the check, any other failure mid-save would still delete records
and leave the list naming them, which is how this spread.

**Revert:** the .ts and .spec.ts in `src/app/Participants Profile Management/participant-delivery-sequence/`.

**Checked:** 4 unit tests, app type check, and e2e cases for both screens (hub PR #42: APPT-21, DPS-01; both fail on the old code).
**Also affected** (a save would crash): Gaurav Chaudhry (active), and four with no active product. The code fix covers them.

**Production data fix (operator-approved, 2026-12-16 16:55 IST).** One write on
`participantdeliverysequence/eFaO9i1BeTuoH39VKnnd`: the 18 dead entries removed, 13 to 4 in both cancelled products.
Active product and all other fields compared equal before and after; no listed deliverable is missing now.

**Revert:** put these back at the start of each product's `delivery`, in this order, as `deliverables/<id>` (type in
brackets; `status` null except the first of each, `ready`). Saving the plan crashes again until the code fix is live.
- `NP655NA82xfU5swTW7j6`: `1qGHtvM01s4wMttdDwyE` CTD Aspiration Form (form), `59qSfjerH4VayVzpL7I1` ATC Understanding
  Validation (form), `m8SBf3gjB58JRvTArfVd` Self ATC Next Cycle (form), `Wtc0dqCVYt3mwyxhSpQM` CTD – Impact Valuation
  Activity (form), `zKiBRPX0ct6u6jKQh0Yx`, `Eh3KRaGf2u1Db1Cyc479`, `RMarluYh5WXps6Gkc2US` CTD Pre Video Ask (videoask),
  `uhl5TdDHxp1NsMcDAAGG` CTD Diagnostics (appointment), `c6HJbevmNbAfdv50zJ0q` CTD Implementation (appointment)
- `Mi9xfAsHAUzTEvzrOZC9`: `SzmV31r0IWxW0tlrotPS` CTD Aspiration Form (form), `mpeU4A6LtiYq1cm6cYpw` ATC Understanding
  Validation (form), `xx0h1AcAI6QOBtimsXtx` Self ATC (form), `rDGlJHfWnciYGdSQjgzw` CTD – Impact Valuation Activity
  (form), `XWCPFW4xkwAfYz53QqEG`, `TJBb8f5QhYv4KkbciD0n`, `69iZbxr4aO8xQNoIsHIe` CTD Post Video Ask (videoask),
  `k4pkpRWmaQHRuXa2nCIs` CTD Diagnostics (appointment), `JpiplEYUQLFXkzXohXit` CTD Implementation (appointment)

**Pending:** release the code fix.
