# 2026-12-18 — Dynamic Studio join mechanics + observer (mentor/admin/developer) investigation

Investigation only, no code changed. Draft plan: `~/.claude/plans/2026-12-18-studio-observer-join.md`.

## What was traced
Live screen is `dynamic-studio-v2` (route `/dynamicstudio`, `app.routes.ts:115`); `validated/04` still cites v1 line numbers.

### How each kind of invitee gets in
| Who | Added by | Sees it via | Enters the call | Zoom identity |
|---|---|---|---|---|
| Paired specialist(s) | `big-planner` → `queue studio pairing.participants` | Lobby card (`loadQueueStudioCounts`: `participants array-contains me`); auto-enter when the LA is live | Start Meeting → `/openmeeting/<la>/queue` | host: `hostsignature` + `zak` + `host_email` (`pairing.includes(me)`, zoom-clientview :932) |
| Participant | Bring To Studio → `studioinvitation` (expiry = studio timer); accepts in `web-studio-invitation` → `assignStudio` creates the LA | queue-web Join Meeting screen | `/openmeeting` → waits until any `specialists` entry in `live assignment log` is joined → role 0 | `participantsignature`, writes `participantReadyAt` |
| Invite-More specialist | `inviteMore` → LA `bonusactivity` / `bonusactivityparticipant` | "Other Studio that you are invited to Join" (`getOutsideStudio`, all ongoing queues) | `visitOtherStudio` → raw `zoomdata.join_url` (OpenVidu: `/joinroom`) — never sees the studio screen | no customerKey → webhook `unknown` |
| Stage-grouping studio | `studioinvitation type:stagegrouping` | accept-other-studio dialog (scoped to your `studioList`) | — | — |

## Why the observer feature is not a one-line role check
- Every studio query is scoped to "me": lobby (`participants array-contains`), live-assignment listener (`studioid in studioList`, max 30), invitations (`specialistpairing array-contains`). A privileged profile with no pairing sees "No studios available".
- Widening `studioList` would be wrong: it also drives auto-enter, the stage-grouping accept dialog and check-in conflict logic. Observed studios need their own state.
- zoom-clientview has two roles only. Anyone not in `pairing` is treated as the participant: it stamps `participantReadyAt` (specialist sees "participant waiting"), its pagehide beacon clears the real participant's flag, and it is held at the specialist-wait gate.
- The webhook (`classifyZoomAttendee`) files non-pairing joiners in the `specialists` map as `unknown`, and `isSpecialistPresentInLog` counts any joined entry — so an observer who joins first would let the participant in before the specialist.
- Meeting is created with `waiting_room: true`; an observer (role 0) must be admitted by the host. Joining as host is impossible without the host account's `zak`.

## Surprises
- `arenastudioactivity.component.ts` role gate around its data reads is commented out again (constructor); the route `roleGuard` still holds. `validated/04` §3a says it was re-enabled.
- `arenastudioactivity` already lists all live LAs per queue (`status in ['live','recording']`) — the query to reuse.

## Pending
Operator decisions in the draft plan (view-only vs act, role flag vs queue-level mentor/admin list, notify specialist). Then: Angular edits, CF classifier change, e2e suite.

## Follow-up: why not reuse `bonusactivityparticipant` for observers
Proposed: on Join, add the observer to `bonusactivityparticipant`. Rejected because:
- It does not open the studio screen (that is built from `queue studio pairing.participants`) and does not change the Zoom role (still not in `pairing`).
- `studioZoomLinkRegenerate` looks up a name for every `bonusactivityparticipant` id in a map built only from `bonusactivity` keys → TypeError → Regenerate breaks for that studio.
- Invite More rebuilds the array from `bonusactivity` keys, so the observer is silently dropped.
- Adding them to `bonusactivity` as well credits them: `studio activity log` / `queue activity log` rows on close, `people_involved`, attendance confirmation, cohort-detail live flag.
A separate `observerparticipant` array is the safe way to record who observed.

## Direction chosen (parked): self-join as a bonus activity
Operator idea: the mentor/admin/developer picks an activity and adds themself to `bonusactivity` (both `bonusactivity` and `bonusactivityparticipant`, as Invite More does). This avoids every objection above: Regenerate and Invite More stay consistent, and activity credit is correct because they join as a specialist doing that activity. It reuses the existing "Other Studio" join path, so it gets the Zoom call but not the studio screen. Writes must use field paths / arrayUnion so a concurrent Invite More isn't overwritten. Separate observer role kept as the alternative if pure watching without credit is wanted. Zoom has no unnoticed way to watch (participant list, LIVE banner, RTMS disclosures, REC indicator).

## Mode toggle for the three roles
Mentor/admin/developer get a lobby toggle: "Join as specialist" (default, today's screen untouched) vs "View other studios" (all ongoing queues + live studios list + self-join). Own-studio listeners (auto-enter, invitation countdown, stage-grouping dialog) are off in view mode so nothing pulls them back into their own studio. Switching to view is blocked during your own live session and checks you out if checked in — otherwise a participant could be invited to a studio nobody is watching.

## Built (branch `feature/studio-view-other-studios`, uncommitted)
Plan: `specs/plans/2026-12-18-studio-view-other-studios.md`.
- Engine (`dynamic-studio-v2.engine.ts`): `canViewOtherStudios`, `resolveStudioMode`, `viewJoinState`, `mergeSelfBonus`, `viewStudioRows`, `studioCallTarget` + DSU-13 unit tests (96/96 pass).
- Component: `studioMode` toggle (remembered in localStorage `dsv2-mode`), `setStudioMode` (blocked during own live session; confirms + checks out of checked-in studios with a `studio checkin log` row), `selectViewQueue` (live LAs of any ongoing queue), `selfJoinStudio` (activity dialog → transaction writes `bonusactivity` + `bonusactivityparticipant` together → `people_involved` arrayUnion → opens the call), `openStudioCall` (OpenVidu `/joinroom` or Zoom `join_url`; snackbar button if the tab is blocked).
- Dialog: `enter-studio-assign` `mode: 'self'` (activity only).
- Why a transaction, not field-path writes: `bonusactivity` can be `null` on the doc, and the two fields must stay identical (CF Regenerate crashes otherwise); reading + writing both in one transaction also can't clobber a specialist's simultaneous Invite More.
- Why reopening in view mode is skipped when checked in or live: a participant could be invited into a studio no one is watching.
- Defaults taken for the open decisions: any activity can be picked (the dialog's full list); no "Observer" activity; no self-leave.
- Pending before push: e2e coverage (hub dynamic-studio suite; new hooks `dsview-*`), operator check in the app.

## Tried in the app (branch dev server on :4310 → production data, operator's Chrome, read-only)
- Toggle shows for the operator's account; "Join as specialist" is the regular screen ("No studios available" for an account with no studios).
- "View other studios": queue dropdown (one ongoing queue in production today), the one live studio listed with participant, stage, specialist + activity; mode remembered across reload; switching back restores the regular screen. No console errors.
- Join pop-up opens with the participant · stage subtitle, activity list with search, "Join call" disabled until an activity is picked; cancelled — nothing written.
- Fixed after the check: toggle was inline with the "No studios" notice (now its own line); Join button used the app's blue (now studio purple).
- NOT tried: an actual Join (would add the operator to a real participant's live session).

## Tested end to end in starlabs-test (worktree dev config switched to starlabs-test; gitignored file)
Test data (live assignment docs, all with `testnote` "Safe to delete", dummy `example.com` join links, no participant token so the Zoom CF stops before creating a meeting):
`dsview-selfjoin-test-1218` (A&H Sep, Join target), `-b` (tester is the participant), `-c` (already has a bonus specialist), `-done` (completed, must not show), `-di` (D&I queue), `-own` (tester in pairing).
Results as Vignesh S (test account with the role):
- List shows only live sessions (completed hidden), updates live; bonus specialists grey.
- Join → activity pop-up → transaction wrote `bonusactivity` {tester: "ATC Orientation shadow"} + matching `bonusactivityparticipant`; pairing/status untouched; call link opened in a new tab; row flipped to "Open call"; studio appeared in "Other Studio that you are invited to Join".
- Join on a session that already had a bonus specialist kept them (both ids in both fields).
- Queue dropdown switches the list (D&I session shown alone).
- "Your studio" label for a session you're paired in; switching to view mode refused while you're live ("Finish or leave your own live session…").
- FOUND + FIXED: the tester was offered Join on a session where they are the PARTICIPANT. New join state 'participant' → "You're the participant" label, and the write refuses it too. Unit test added (96/96).
Not tested: the check-out confirm when switching while checked in (needs a checked-in studio; native confirm dialogs stall the Chrome tool); `people_involved` (test sessions have no token).

## Toggle for invited people too (operator, same day)
- Anyone in a live session's `bonusactivity` (Invite More or self-join) now gets the toggle while they have ≥1 invite; mentor/admin/developer always have it.
- Their "View other studios" = "Studios you're invited to" across all ongoing queues (from the existing `outsideLiveAssignment` feed), each with **Open call**; no queue picker, no whole-queue `live assignment` listener (they must not read every live studio), and the old "Other Studio" block is hidden in that mode since the list replaces it.
- Toggle stays visible while in view mode even if the last invite ends, so they can switch back. Non-privileged users always open in specialist mode (only the three roles reopen in view mode).
- Bug caught in review: **Open call** went through `selfJoinStudio` (role-gated) → invited-only users couldn't open. Now calls `openStudioCall` directly.
- Engine: `studioModeToggleVisible`, `canEnterViewMode`, `ViewStudioRow.queueId` (98/98 unit tests).
- Checked in starlabs-test by switching `canViewOtherStudios` off in memory (Angular dev `ng.getComponent`): invited list of 2 with queue names, own subtitle, Open call opened the link, no queue picker / no whole-queue listener. Real non-privileged login not tried.
- Why the Invite More dialog isn't used in its 'invite' mode for self-join: its chips come only from the queue event's cohorts (the three roles usually aren't in them), it would let a non-member add OTHER people into a session, and its result merges into the session the screen has open (none in the lobby). 'self' mode is the same component.
- Test data note: `dsview-selfjoin-test-own` pairing moved off the tester so view mode isn't blocked.

## View ATC + Join call + Enter studio (operator, same day — plan specs/plans/2026-12-18-studio-view-atc-enter-studio.md)
What changed:
- View-mode rows: mentor/admin/developer get **View ATC · Join call · Enter studio**; invited-only people get **Join call · Enter studio** (no View ATC — operator). Only the three roles can add themselves to a studio they weren't invited to; the activity pop-up shows the first time only. "Open call" is gone (Join call replaces it).
- **Enter studio = watch-only** (operator choice). `observedStudioId` makes `getStudio()` list that studio as if it were yours, so the existing live-assignment listener + `onStudioSelect` render the normal live panel. `isObserving` hides: check-in/waiting list, Invite More, Send back, Move Next Stage (header + footer), Prescribe ATC + AEL steps, host Start Meeting / regenerate link (a "You're watching — Join call" card replaces the Zoom step), Mark-procedure buttons disabled. Kept: participant, previous/submitted ATC, forms, notes, Join call, View ATC (three roles).
- `?observe=<studioId>` keeps you inside across a reload (re-checked: still a live session you're in, and no live session of your own). Leave studio / session ended → back to the list.
- **View ATC** finds the session's ATC draft in `temporary_ATC` (firestore-atc): `liveassignmentid == session` first, else the participant's open drafts not tied to another session (a bonus specialist's draft has no `liveassignmentid` — prescribe only links it when the prescriber is in `pairing`). One → opens `/liveprescription/<id>` in a new tab (tab opened on click, then pointed at the draft, so it isn't popup-blocked); several → picker by author + save time; none → snackbar. Read-only.
- Engine: `pickAtcDrafts`, `viewRowActions`, `canJoinWithoutAdding`; DSU-14 (102/102).

Why:
- Watch-only because the observer isn't the session's owner: moving the participant, checking the studio in/out or starting the Zoom meeting as host from someone else's studio would surprise the paired specialists.
- New tab to `/liveprescription` (operator choice) over a pop-up: reuses the existing live screen unchanged. Cost: that route's `dashboard` access entry in production only allows `participant` today — mentor/admin/developer must be added (production config change, not done; needs operator OK).
- Invited-only people get Enter studio but not View ATC: they're already part of the session, but the live ATC draft is for the three roles.

Bugs found while trying it (starlabs-test, Vignesh S):
- Entering a studio left the stage-grouping `array-contains-any` query with an empty list (the watched studio is excluded from it) → Firestore threw and the live-assignment listener never started → blank screen. Query now skipped when empty.
- "No eligible stages found for this Studio!" alert fired for the watcher (waiting-list stages are irrelevant to them) → suppressed while watching.
- Leaving left `?observe=` in the URL (two back-to-back router merges; the later one restored it) → one navigation clears both `observe` and `step`.

Tried in starlabs-test (operator's Chrome, Vignesh S):
- Rows show the three buttons; participant row shows the chip only. Enter studio (already a bonus specialist → no pop-up) opened the live panel watch-only with Watching / View ATC / Join call / Leave studio; Prescribe ATC step absent; Zoom step shows the watcher card; footer has no Move Next Stage. Reload stayed inside. Leave studio → list, URL clean.
- Invited-only (role flag switched off in memory): invited list rows show Join call + Enter studio only; inside: no View ATC / Invite More / Move Next.
- Test data: new `queue studio pairing/dsview-test-studio-1218` (A&H Sep queue, Meena paired, testnote "safe to delete"); `live assignment/dsview-selfjoin-test-1218.studioid` pointed at it.
- NOT tried: View ATC (reads ATC drafts — ATC data in real projects is off-limits for testing; emulator only), the session-ended auto-leave (would need completing a test session, which fires CFs), Join call on a not-yet-joined studio for the three roles via Enter studio (same transaction as the earlier tested Join).
- Note: the live panel itself loads the participant's previous/submitted ATC (existing behaviour) — so entering a studio on starlabs-test read that participant's ATC there.
- Manual update (same day): the activity pop-up's button now says what you clicked ("Join call" / "Enter studio") instead of "Continue", so the manual's existing pop-up screenshots stay right; the view-mode subtitle for the three roles now reads "Watch its ATC, join its call, or enter the studio to watch." Manual (Claude doc 148921dc…) got Enter studio + View ATC sections and 4 new screenshots; PDF re-exported to ~/Downloads (13 pages).
