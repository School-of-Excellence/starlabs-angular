# Studio: View ATC + Join call + Enter studio (mentor / admin / developer)

Branch: `feature/studio-view-other-studios` (builds on 9315d041). Approved by operator 2026-12-18.

## What the user sees

**Outside the studio** (View other studios list, mentor/admin/developer only) — each live row gets 3 buttons:

| Button | Writes bonus activity? | What it does |
|---|---|---|
| View ATC | No | Opens the ATC being filled for that session, read-only, updating live |
| Join call | Yes (activity pop-up, first time only) | Today's Join: adds you to bonusactivity, opens the call |
| Enter studio | Yes (activity pop-up, first time only) | Adds you to bonusactivity, then opens that studio's inside screen (participant, stages, forms, ATC, call buttons) |

Already in the session → Join call / Enter studio skip the pop-up. You're the participant → only the "You're the participant" chip (no buttons).
Invited-only users (no mentor/admin/developer, already in the session's bonus activity): **Join call + Enter studio (watch-only)**, no View ATC — operator change, 2026-12-18. They can't add themselves to studios they weren't invited to.

**Inside the studio** (mentor/admin/developer, while the studio has a live session) — a "View ATC" button in the live panel header, same viewer.

## Finding the ATC being filled

Draft lives in `temporary_ATC` (firestore-atc). Each draft stores `liveassignmentid`, `profileid`, `delete`, `authorprofileid`.
1. `liveassignmentid == <session>` and `delete == false`
2. else `profileid == <participant>` and `delete == false` (a bonus specialist's draft has no liveassignmentid — the prescribe screen only links it when the prescriber is in `pairing`)
3. 0 → "No ATC is being filled for this session yet." · 1 → open it · several → pick by author name.

Read-only: never writes ATC data.

## Edits

| File | Change |
|---|---|
| `dynamic-studio-v2.engine.ts` | `pickAtcDrafts(drafts, laId, participantId)` (match order above, newest first); `rowActions(row, privileged)` → which of the 3 buttons show; unit tests (DSU-14) |
| `dynamic-studio-v2.component.ts` | `viewSessionAtc(la)` (query → picker → new tab `/liveprescription/<id>`); `enterObservedStudio(row)` (bonus write via the existing transaction, then switch to specialist mode on that queue with `observedStudioId`); `getStudio()` also includes `observedStudioId` in `studioList` so the existing live-assignment listener + auto-enter render it; `isObserving` flag hides the session-changing controls; clear it on Back (returns to the view list) / when the session ends |
| `dynamic-studio-v2.component.html/.css` | 3 buttons on view rows (`dsview-view-atc-btn`, `dsview-join-call-btn`, `dsview-enter-studio-btn` — Join renamed "Join call"); "View ATC" in the live panel (`studio-view-atc-btn`) |
| URL | `/dynamicstudio?observe=<studioId>` so a reload keeps you inside the studio you entered |

## Decisions (operator, 2026-12-18)

1. **Enter studio = watch-only.** Hidden for an entered (not paired) studio: check-in toggle, Bring to studio, Cancel invite, Move to next stage, Back to queue, Invite more, Prescribe ATC. Kept: participant info, stages, forms, notes, call buttons, View ATC.
2. **View ATC opens `/liveprescription/<draftId>` in a new tab.** Needs `mentor`, `admin`, `developer` added to the `/liveprescription` access entry (dashboard doc `finUNEFnplEK8MSGsyrV`, child route) in production and starlabs-test — today `['participant']`. The live-prescription component itself is unchanged.

## Checks / risks

- ATC data: real databases are off-limits for testing — View ATC can only be tested on the emulator (or by you on production). Building and unit tests are fine.
- firestore-atc security rules must let these roles read `temporary_ATC` (prescribe screen already reads it for admin/developer — mentor to confirm).
- Entering a studio you're not paired in: CF `studioZoomLinkRegenerate` already handles bonus participants (keys kept in step by the existing transaction).
- No e2e (per operator).
