# APPROVED 2026-12-18 — View other studios + self-join (mentor / admin / developer)

Status: approved by operator 2026-12-18 ("go ahead and build the toggle and self-join flow"). Branch `feature/studio-view-other-studios`. Screen: `/dynamicstudio` → `src/app/queue system/dynamic-studio-v2/`.

## Chosen direction: self-join as a bonus activity (operator idea)
Reuse Invite More: the privileged user adds THEMSELF to the live assignment's `bonusactivity` with an
activity they pick. Downstream code already treats bonus specialists as real session specialists.

### Mode toggle (mentor / admin / developer; and invited people)
Segmented toggle in the lobby header: **Join as specialist** (default) | **View other studios**.
- **Join as specialist** = today's screen, unchanged: own studios, check-in, waiting list, auto-enter.
- **View other studios** = queue picker over ALL ongoing queues + the live-studios list below. Own-studio machinery is off: no auto-enter into own studio, no invitation countdown, no stage-grouping accept dialog, no waiting list.
- Switching to View: blocked while you're in a live session of your own ("Finish or leave your session first"); if checked in, confirm "Switching will check you out" and check out (same write + `studio checkin log` row as `backToStudios`), so no participant gets invited to an empty studio.
- Remembered per user in `localStorage` (`dsv2-mode`); always falls back to Join as specialist for anyone without the roles.
- Studios you've joined via bonus activity stay listed in "Other Studio that you are invited to Join" in BOTH modes.
- Anyone else who is in a live session's `bonusactivity` also gets the toggle while invited; their view mode lists only "Studios you're invited to" (all ongoing queues) with **Open call** — no queue picker, no Join.

### Full flow
1. Mentor/admin/developer opens Dynamic Studio, switches to **View other studios**, picks a queue.
2. Lobby shows a "Live studios in this queue" list: every `live assignment` with `queueid == Q`, `status == 'live'` (participant, stage, specialists + activities, call status).
3. They click **Join** → dialog: pick ONE activity (they are the specialist; no chips).
4. Write in one transaction (read the live doc, add me to `bonusactivity`, set `bonusactivityparticipant` = its keys), so a specialist's Invite More at the same moment isn't overwritten and the two fields never drift:
   - `live assignment`: `bonusactivity` += { me: activityId }, `bonusactivityparticipant` = keys of `bonusactivity`
   - `queue_token` (LA's token): `people_involved` = arrayUnion(me)
5. The existing "Other Studio that you are invited to Join" picks the studio up (`getOutsideStudio`) → `visitOtherStudio` → Zoom `join_url` (OpenVidu: `/joinroom`). Also open it right after the write so it's one click.
6. Zoom waiting room is on → the studio's host admits them. They show in Zoom under their own name.
7. On close the CF writes `studio activity log` + `queue activity log` rows for them with that activity, and they appear in "Confirm who attended" — same as any Invite More specialist.

### Edits
| # | File | Change |
|---|---|---|
| 1 | `dynamic-studio-v2.component.ts` | `canJoinAnyStudio = roles.mentor \|\| roles.admin \|\| roles.developer`; `studioMode: 'specialist' \| 'view'` (+ localStorage). `setStudioMode()` with the live-session block and check-out confirm. In view mode, queue chips come from `ongoingQueueList` (today `queuesWithStudios` hides queues where you have no studio) and the own-studio subscriptions in `getStudio()` (auto-enter, invitation countdown, stage-grouping dialog) are skipped; switching back re-runs `onQueueSelect()`. |
| 2 | same | Subscribe live LAs of the selected queue → `queueLiveAssignments` (separate from `studioList` so auto-enter / stage-grouping dialog / check-in logic don't fire). Hide rows where you're already in `pairing` or `bonusactivityparticipant`. |
| 3 | same | `selfJoinStudio(la)`: open the dialog (#5), do the #4 writes, then `visitOtherStudio(la)`. |
| 4 | `dynamic-studio-v2.component.html` | Mode toggle in `.ds-lobby-head` (only for the 3 roles). In view mode: queue picker + "Live studios in this queue" section with **Join** per row, and the own-studio grid hidden. Literal `data-testid`s. |
| 5 | `enter-studio-assign.component.ts/.html` | New `mode: 'self'`: activity dropdown only, no specialist chips (they're not in the event's cohorts, so chips wouldn't list them), returns `{ bonusactivity: { [me]: activityId } }`. |
| 6 | e2e hub, dynamic studio suite | Admin (no pairing) switches to View, sees live LAs of a seeded queue and joins → `bonusactivity`/`bonusactivityparticipant`/`people_involved` written; checked-in admin switching to View is checked out (+ log row); admin in a live session can't switch; changeagent-only user sees no toggle (negative control); switching back shows the regular studio. |

### Decide when we resume
- Which activities may they pick: all `bigactivity`, or only this stage's activities?
- Credit: picking an activity logs them as having delivered it. If someone only wants to watch, a dedicated "Observer" `bigactivity` keeps stats clean (reports would need to exclude it).
- Leave: no way to remove yourself from `bonusactivity` today (same for Invite More).

### Known gaps it does NOT close (same as Invite More specialists today)
- No studio screen for bonus specialists — they only get the Zoom call (studio view is built from `queue studio pairing.participants`).
- Joined through the raw `join_url` → no `customer_key` → webhook logs them as `unknown` in `live assignment log.specialists`. They count as "specialist in call" (participant wait screen + opportunity-dashboard call-start), which is acceptable for a real specialist.
- Zoom topic lists bonus names only at creation/regenerate.

## Alternative kept on file: separate observer role
Only if pure watching (no activity credit) is wanted: read-only studio view, `/openmeeting?as=observer` third role in `zoom-clientview`, CF `classifyZoomAttendee` → `observers` map, opportunity dashboard "Observers" line, `observerparticipant` record field. Never use `bonusactivityparticipant` alone without `bonusactivity`: CF `studioZoomLinkRegenerate` (~:1572) crashes on it and Invite More drops it.

## Watching without being in the call (checked 2026-12-18)
Zoom: not possible unnoticed (participant list, LIVE banner for streams, RTMS disclosures + app name on tiles, REC indicator). Own LiveKit rooms (1/2,335 studios) can mark a token hidden. Either way needs participant notice first.
