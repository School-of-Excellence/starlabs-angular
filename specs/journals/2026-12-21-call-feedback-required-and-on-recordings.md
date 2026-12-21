# 2026-12-21 — Call feedback is required, and shows on OpenVidu Recordings

Operator request. Also on charan-release (copied from feature/join-ready-check, same base files). Builds on `specs/plans/2026-12-05-specialist-call-feedback.md`.

## What changed
| Screen | Change |
|---|---|
| Call page, feedback pop-up (`call-feedback-dialog.component.ts`) | No Skip button (hook `scf-skip` removed). It already opened with `disableClose`, so Esc and clicking outside don't close it either. |
| OpenVidu Recordings (`openvidu-recording.component.*`) | Under each recording: "Call feedback" with each host's name, stars, what went wrong, comment, time and app version. With no recordings, it shows under "No recordings found". "No feedback for this call" when there is none. |
| `call-feedback.ts` | `feedbackRows()`: the room's feedback map as rows (valid entries only, issue labels, oldest first). Unit test CFB-06. |

## Why
| Decision | Why |
|---|---|
| Same feedback under every recording of a room | Feedback is stored per call (room), not per recording. A room with 3 recordings shows the same answers 3 times, which is what "under each recording" asks for. |
| Shown even without a recording | Many calls aren't recorded; their feedback would otherwise be invisible. |
| Names from `profile_data/<hostId>.name`, id as the fallback | The feedback map is keyed by profile id. One read per host, kept per page. |
| Still not truly forced | Closing the tab or the browser after leaving skips it. Only the in-page ways out were removed. |

## Verification
- Unit: `src/app/LiveKit/**` 60/60; tsc clean.
- starlabs-test in Chrome: room "Feedback Chcek 3" shows Vignesh S, 2 stars, comment, under its recording. "Feedback Check 2" (no recording, no feedback) shows "No feedback for this call". No console errors.
- Hub: OR-FB1 (two hosts, junk dropped, name lookup and id fallback), OR-FB2 (negative control), OR-ADDR1. Listed, **not run**. hook-diff aligned for both folders.
- The pop-up without Skip was not seen in a real call.

## Revert guide (per screen)
- **Pop-up:** put back `<button type="button" class="scf-skip" data-testid="scf-skip" (click)="ref.close(null)">Skip</button>` after the Save button, and its `.scf-skip` style. Hub: the `scf-skip` line in `call-feedback-addressable.spec.ts`.
- **Recordings screen:** remove the `feedbackBlock` template, the `or-feedback-row` row and the `or-feedback-norec` box from the `.html` (unwrap the `ng-container` around the recording row), the "Call feedback" CSS block, and `feedback`, `stars`, `hostNames`, `loadHostNames()`, `hostName()` and the two lines in `selectRoom()` from the `.ts`. Hub: delete `queue/openvidu-recording-feedback.spec.ts`.
