# Plan — specialist feedback after every OpenVidu call

Status: APPROVED 2026-12-05 (rev 3, operator). Branch `feature/specialist-call-feedback` off
`origin/feature/join-ready-check` (the version check exists only there).

## What is new
1. **A short form** shown to the specialist (room host) only, when they leave the call. The participant is never asked.
2. **One new field** on the existing `openviduroom/<roomId>` doc: `feedback`. Nothing else is added anywhere.

## The new field
`openviduroom/<roomId>.feedback` is a map with one entry per specialist (key = their profile id).

```
feedback: {
  "<specialistProfileId>": {
    rating:    4,                         // 1–5 stars: how was the call quality
    issues:    ["echo", "video_froze"],   // what went wrong (asked only when rating ≤ 3), else []
    comment:   "Participant on mobile data",  // optional, "" if empty
    version:   "1.0.145",                 // STARLABS web version the specialist was on (webVersion(), from the deploy)
    at:        <server timestamp>         // when the feedback was given
  }
}
```

The `issues` values are: `cant_hear_participant`, `participant_cant_hear_me`, `choppy_audio`, `echo`,
`video_froze`, `participant_dropped`, `participant_couldnt_join`, `other`.

**Version in two places (operator 2026-12-05):**
- **`releases`:** on join, `recordMyRelease()` stops skipping hosts, so `releases.<hostId>` is written for specialists too.
  - The "old version" lines stay participant-only: `oldInCall()` and the waiting / not-joined rows already skip hosts.
- **The feedback entry:** `version` is the version the specialist had loaded when they gave the feedback.

Who, which session and which cloud are **not** stored again: the room doc already has `hosts`,
`participantid`, `sessiontype`, `sessionid` and `mediaProvider`.

## When the form shows
- **Who:** only a host. **Participants never see the form or anyone's feedback.** No screen shows `feedback`
  to them. Note: it sits on the room doc their page already listens to, so it is in their browser's data but
  never displayed. That is the trade-off of keeping it in the room doc.
- **When:** after pressing **Leave** or **End call for all**, or when another host ends the call for everyone. Only if they were in the call for at least 1 minute (counted on the page, not stored).
- **Hooked to the buttons and the room-closed snapshot, not to `leaveRoom()`.** `leaveRoom()` also runs on a failed join, on removal and on a closed connection, and none of those should ask.
- **Never:** on a network reconnect, an automatic rejoin, a tab close or refresh, a failed join, or the waiting room.
- **Leave → rejoin → Leave again (operator 2026-12-05): asked again, pre-filled** with their earlier answer.
  - One tap saves it, and the new answer replaces the old.
  - **Skip** keeps the earlier answer untouched.
  - The first time, Skip writes nothing.

## Cloud Functions check (done 2026-12-05)
- **No trigger on `openviduroom`.**
  - Not in any functions repo under `~/Projects/Functions`.
  - Not deployed on starlabs-test or production.
  - The only Firestore triggers are on other collections. The `openvidu*` functions are HTTP or scheduled.
- **Functions that write the room doc use `update` or `set(..., {merge:true})`**, so they never wipe `feedback`:
  - `createOpenViduToken` and `createLivekitCloudToken` stamp `provider`;
  - the webhook writes `roomstatus` and `recordingstatus`;
  - the OCI pre-create sets the full doc only when the doc doesn't exist yet.
- **`endCall()` cleanup** in the app deletes only `precheck`, `waiting`, `admitted` and `denied`.
- **Side effect:** anyone still in the call gets one extra room-doc snapshot when a specialist saves. It's harmless.

## Changes
| # | File | What |
|---|---|---|
| 1 | `src/app/LiveKit/call-feedback/call-feedback-dialog.component.ts` (new) | The form: stars, issues, comment; Submit / Skip. Hooks `scf-*`. |
| 2 | `src/app/LiveKit/call-feedback/call-feedback.ts` (new) + unit spec | `shouldAskFeedback(isHost, minutesInCall)` and `feedbackEntry(answers, version)` |
| 3 | `join-livekit-call.component.ts` | Note when the host connected on this page (kept through the automatic `rejoin()`), used only for the 1-minute rule. The Leave button, End call, and the "room closed by another host" snapshot each: leave first, then (host only, ≥ 1 min) open the form pre-filled from `feedback[me]` if present, then `updateDoc(room, { ['feedback.' + me]: entry })`. |
| 3b | `join-livekit-call.component.ts` `recordMyRelease()` | Drop the `hosts.includes(me)` skip: hosts' versions go into `releases` too. Unit spec stays green (the rule is unchanged). |
| 4 | `join-livekit-call.component.html` | After saving, the host's leave screen says "Thanks — feedback saved". |
| 5 | Journal | `specs/journals/2026-12-05-specialist-call-feedback.md` (why plus revert guide) and a copy of this plan in `specs/plans/`. |
| 6 | e2e (`queue` suite) | Host leaves → form → `feedback.<hostId>` is on the room doc. Participant leaves → no form, and `feedback` is not rendered anywhere on their page. Host joins → `releases.<hostId>` is written. Under 1 minute → no form. Rejoin + leave → form pre-filled with the first answer. |

## Not in this plan
A screen to read the feedback (per specialist, per day, low ratings flagged).
