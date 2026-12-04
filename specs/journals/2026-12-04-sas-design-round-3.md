# 2026-12-04 — Specialist Studio design round 3: why it landed this way

Plan: `specs/plans/2026-12-04-sas-design-round-3.md`. Revert: row 8 of `specs/journals/2026-11-23-sas-calendar-status-filter.md`.

## Decisions (operator, 2026-12-04, from per-change comments on the plan mock)

| Topic | Decision | Why |
|---|---|---|
| Slot model (A) | Keep today's per-activity slot lists; **no hand-closing** of single slots. Edit slot, Merge and Slot plan (4, 5, 7) dropped | A hand-closed slot is `available: false` with no record behind it, so today's cancel reopens it (it can't tell "closed by a booking" from "closed by hand"). Without a new `closed` flag the feature would silently undo itself; the operator chose to drop the feature instead of adding the field |
| Who cancelled (B) | Required, **nothing pre-selected**; stores `cancelledby` = a profile ref | The label is derived, not stored: id = `bookedby` → participant, in `hosts` → specialist, else A&H team. No role field to keep in sync |
| Cloud Function | **None.** Cancel + slot release run in one client transaction that the screen waits for | The stuck-slot bug (≈1 cancel in 6 since June) comes from `authguard.cancelAppointment` freeing the slot in a separate, unawaited write. One awaited transaction fixes it without a new function |
| Time on cancel | Participant / A&H → reopens; specialist → stays closed; < 30 min to start → stays closed | Approved with change 9. "Stays closed" needs no field: the cancelled session itself (cancelledby = host, or cancelledon late) is the record, and a later cancel nearby queries those (`keepsTimeClosed`) before reopening |
| Double booking | A reopen skips any slot another booking still overlaps | Found 2026-12-04 in today's cancel: it reopened every unbooked overlapping slot, e.g. Consultation 10:30–11:30 while EI 11:00 was still booked. Fixed in `releaseSlots` |
| Reschedule | Cancel (who asked) → Book Session By participant on that participant + activity; links `rescheduledfrom` / `rescheduledto` | Operator: "reschedule = cancel the booked and select another available slot". Booking needs the activity `ready`, which the cancel's `updateDeliveryStatus` sets, so cancel must come first. Offered only for product sessions (not Journey Coaching / onboarding, booked elsewhere) |
| Queue | Any action blocked on a session booked through the Queue Planner (`queue availability.appointmentref`) | Operator: "if it is taken in the queue, don't allow any actions". Checked again at cancel time (`queueTaken`), not only from the loaded list |
| Remove range (6) | Deletes whole windows with nothing booked; partly booked / queue-held windows stay and are listed; activity picker narrows the list | Follows from no hand-closing. Each window is re-read inside a transaction before delete, so one booked meanwhile is kept |
| Saved filters (D) | Local storage | Operator choice; lost on another browser, which is accepted |
| Break (13) | Not built | Operator: not needed |

## Found
- `requestApptCancel` (Breakthroughs app cancels) lives outside this repo; app cancels won't carry `cancelledby` until it stores the participant there. Old cancels have no `cancelledby` and still read "Cancelled".
- Production reads were not possible this session (gcloud token expired), so whether queue-booked appointment docs carry their own queue marker is unverified; the screen uses `queue availability.appointmentref` instead.

## Verified
- Unit specs: 147/147 across the studio and book-appointment folders (new: cancel rules, `releaseSlots`, dialogs, queue gating, Remove dialog, Utilisation picker / saved filters / No-show).
- Browser run on **starlabs-test** (worktree server :4350, A&H view, 4 Dec 2026 ~17:30 IST), checked against the raw docs through the component:
  - Reschedule (participant): old doc `cancelled`, `cancelledby` = bookedby, `cancelledreason`, `rescheduledto`; new doc `rescheduledfrom`; the old time reopened on both joint hosts' docs (slots 18:30 and 19:00 offered again). Label "Rescheduled".
  - Specialist cancel (joint, picked Saravanan): `cancelledby` = that host; the time stayed closed on BOTH hosts' docs. Label "Cancelled by specialist".
  - A&H cancel (picked Vignesh S, no reason): all six slots reopened; `cancelledby` = Vignesh; no `cancelledreason` field written.
  - Remove availability: queue-held windows listed as kept; a freed window was deleted (Total available 192h → 187h 30m).
  - Utilisation: specialist multi-pick, save / apply / delete saved filter (localStorage `sas-util-saved-filters`).
  - Not testable live: queue blocking (no upcoming queue-booked session in test data), the 30-min late rule, No-show (nothing marked). Unit specs cover them.

## Gaps found in the test run
- **Booking says "Could not book" after it saved** (code from before round 3, `db086d38`): `createJourneyRecord` reads `delivery.sequenceref.path`; one of Jim Mathaniah's delivery entries has no `sequenceref`, so it throws AFTER `batch.commit()`. The appointment is booked and the slots are closed, but the delivery status, `participantdeliverysequence` and `fileref` are not updated.
- Joint specialist cancel closes the time for the other host too. Open design question: should only the cancelling host's time stay closed?
- "Cancelled by specialist / A&H team" doesn't name the person, though `cancelledby` holds the id.
- The A&H picker doesn't default to the signed-in A&H user.
- Book Session lists each joint slot twice (once per host order) and shows the product twice for a participant with two enrolments (book-appointment, from before round 3).
- Remove availability closes with no confirmation message.
- Utilisation toolbar wraps (Save filter on its own row); the applied saved-filter chip isn't highlighted.
- From the earlier read-only look: the Time slots / Delivery activities views hide cancelled sessions; the Overview header wraps; "Cancel session" in the menu isn't red; sessions without a matching window go to the end of the day column out of time order.

## Fixes for the test-run gaps (operator: "Fix all listed")
| Gap | Fix | Why |
|---|---|---|
| "Could not book" after a booking saved | `createJourneyRecord` reads `sequenceref?.path`; a journey-update failure after `batch.commit()` is logged, not thrown. book-appointment's own product list skips delivery entries without a sequenceref | The commit is the booking. Reporting failure after it made A&H retry a session that had gone through |
| Joint specialist cancel closed both hosts' time | `reopensTime(kind, start, at, hostId, byId)`: a specialist cancel keeps only the canceller's availability closed; `keepsTimeClosed(a, hostId)` uses the same rule for blockers. Late cancels still close everyone's | The partner didn't cancel; their time is still theirs to give. Verified live: Srinivasan's slots reopened, Charan's stayed closed |
| Label didn't name the person | `cancelLabel(a, name)` → "Cancelled by Saravanan A (specialist)" | `cancelledby` already holds the id; no new field |
| A&H picker empty | Pre-fills the signed-in user when they are an A&H member. The kind is still never pre-selected | The operator's rule was about the kind ("dont select any option"); the person inside A&H is a convenience |
| A host could be picked as "A&H team" | The session's own hosts are left out of the A&H list | Who cancelled is read back from the id alone; a host's id reads as a specialist cancel (found live: Vignesh, host and A&H, showed "specialist") |
| Remove gave no message | The toast was there (3 s, missed by the check); now 5 s with OK | |
| Utilisation toolbar wrapped; applied filter not shown | Save filter moved to its own "Saved filters" row; the applied chip is highlighted (`isApplied`). Chip class renamed `.sas-sf` | Round 3's `.sas-chip` override also restyled the Add availability type chips (same class) |
| "Cancel session" not red | Colour set inline on the menu item | The menu renders in an overlay, outside the component's CSS and `--bt` tokens |
| Overview header wrapped | Title shrinks first; actions don't wrap at ≥ 900 px | The select's intrinsic width is under-measured, so the actions box was sized too small |
| Book Session listed joint slots twice | `mergeSlots` keeps one per start + end + host set | `book()` rebuilds `hostRole` from the host set, so swapped orders are the same booking |
| Product listed twice for two enrolments | With a type filter, an enrolment with nothing matching is dropped when another one matches | |
| Slot views hid cancelled sessions | `dayColumns(..., withCancelled)`; the studio's Day / Time slots / Delivery activities pass it (only with Booked / Not booked off). Month counts unchanged | Replaces the 2026-10-01 "cancelled left out" for these views (operator approved via the gap list) |
| Day column out of time order | Windows and window-less sessions merged into one time-ordered `items` list | |

Verified: unit specs 154/154; production build OK (the `@media` warning is the journey-coach dashboard's, not ours); in the browser on starlabs-test: header on one line, cancelled sessions in Time slots, saved-filter row + highlight, red menu item, joint per-host cancel (raw slot docs), queue-booked session shows only View details / Copy Zoom link. Not checked live: Book Session de-duplication (no joint pair bookable for a participant in the test data) — unit spec covers it.
Test data added on starlabs-test: Test 106 EI Diagnostics Fri 4 Dec 21:00 (Charan + Srinivasan), booked then cancelled by Charan.

## Pending
- Hub spec `appointments/specialist-appointment-studio.spec.ts`: new hooks (`sas-remove-*`, `sas-cancel-*`, `sas-home-showby-*`, `sas-home-menu-cancel/-reschedule`, `sas-util-*`, `sas-avail-pick`, `sas-book-reschedule`) plus the earlier rounds' unregistered ones — before push.
- `requestApptCancel`: store `cancelledby` = participant (separate repo + functions deploy).
