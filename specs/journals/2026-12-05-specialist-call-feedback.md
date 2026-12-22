# 2026-12-05 — Specialist feedback after every OpenVidu call

Plan: `specs/plans/2026-12-05-specialist-call-feedback.md` (approved by operator 2026-12-05, rev 3).
Branch: `feature/specialist-call-feedback`, cut from `origin/feature/join-ready-check` at e3c3a53d. That branch
is the only one with the version check (`releases`), and this work reuses and extends it.

## What landed
- **The form.** A room host who leaves the call is asked:
  - rating (1–5);
  - what went wrong, asked only for a rating of 3 or less;
  - an optional comment.
- **Where it's stored.** `openviduroom/<roomId>.feedback.<hostId> = { rating, issues[], comment, version, at }`.
- **Host versions.** `recordMyRelease()` now records hosts in `releases` too.

## Why each constraint
| Decision | Why |
|---|---|
| Stored in the room doc, not a new collection (operator) | One place per call. The room doc already holds `hosts`, `participantid`, `sessionid` and `mediaProvider`, so none of those are copied. |
| Only room hosts (`roomDetail.hosts`), not `isHost()` | `isHost()` also returns true for developer/tester roles, so testers joining as participants would have been asked. The operator rule is "never ask the participant". |
| Triggered from the Leave buttons (`leaveRoom(true)`), End call, and the room-inactive snapshot — not from every `leaveRoom()` | `leaveRoom(false)` also runs on a failed join, a removal, an intended disconnect and the token-wait failure. None of those is the end of a call. |
| Never on reconnect or automatic rejoin | They don't go through Leave. `firstConnectedAt` is set once per page and kept through `rejoin()`. |
| ≥ 1 minute connected on this page | A host who joins and leaves straight away (wrong room, testing devices) has nothing to rate. The time is not stored (operator dropped `minutes`). |
| Asked once per page, `feedbackAsked` | End call triggers both its own ask and the room-inactive snapshot. The flag makes sure only one dialog opens. |
| Rejoin → asked again, pre-filled (operator) | Rejoin after Leave is a page refresh, so the page reads `feedback[me]` from the room doc and fills the form. Skip writes nothing, so the earlier answer stays. |
| `completed` and `minutes` dropped (operator) | Not needed. |
| `version` in the entry **and** hosts in `releases` (operator) | `releases` held participants only, so the specialist's version was nowhere. The "old version" lines still skip hosts: `oldInCall()` filters hosts, and hosts never appear in waiting or precheck rows. |
| Participants never shown feedback | No template reads `feedback`. It is in the room-doc snapshot their page already listens to, but never displayed. That is the cost of keeping it in the room doc. |

## Cloud Functions check
- **No Firestore trigger on `openviduroom`:**
  - not in any repo under `~/Projects/Functions`;
  - not deployed on starlabs-test or production (read-only `gcloud functions list`).
- **Every function write to the room doc is `update` or `set(…, {merge:true})`,** so none can wipe `feedback`.
- **`endCall()` cleanup** deletes only `precheck`, `waiting`, `admitted` and `denied`.

## Verification
- **Unit:** 11/11 pass, run with:
  ```
  ng test --ts-config=tsconfig.unit.json --include="**/call-feedback/*.unit.spec.ts" --include="**/ready-check/*.unit.spec.ts"
  ```
  The new tests are CFB-01…05, covering:
  - who is asked;
  - the 1-minute rule;
  - pre-fill, including junk in the doc;
  - issues dropped for a high rating;
  - the comment trimmed.
- **Build:** `ng build --configuration development` passes.
- **Not checked in a live call yet.** That needs a host and a participant on a real call for more than a minute. The first real check is on starlabs-test.

## Revert guide (per screen)
- **Whole feature:** delete `src/app/LiveKit/call-feedback/`, then in `join-livekit-call.component.ts` remove:
  - the two `call-feedback` imports;
  - `firstConnectedAt`, `feedbackAsked` and `feedbackSaved`;
  - the `firstConnectedAt` line after `meetingRoomStatus = "connected"`;
  - `void this.askCallFeedback()` in three places: the room-inactive snapshot, the end of `leaveRoom()` and the end of `endCall()`;
  - the `askCallFeedback()` method.

  Then remove the two `lkj-feedback-saved*` lines from the `.html` and the `.lkj-feedback-saved` rule from the `.css`.
- **Hosts in `releases` only:** put `hosts: string[]` back into `recordMyRelease(roomId, hosts, releases)`, restore `hosts.includes(me) ||` in its guard, and pass `data["hosts"] || []` at the call site.
- **Data:** the `feedback` map on room docs is harmless if left in place. Nothing else reads it.

## Pending
- e2e coverage in the hub (`queue` suite, hooks `scf-*`, `lkj-feedback-saved*`).
- A screen to read the feedback (not in this plan).
