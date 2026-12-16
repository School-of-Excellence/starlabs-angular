# 2026-12-09 — OCI "server ready" means LiveKit answers

Plan: `specs/plans/2026-12-09-oci-ready-means-livekit-answers.md`. App: `feature/join-ready-check`.
Functions: starlabs-cloud-function `feature/oci-ready-livekit` (`docs/journals/2026-12-09-oci-ready-means-livekit-answers.md`).

## Why
- **Production, 9 Dec:**
  - two OCI calls never connected;
  - each time the master VM started and the media node passed the 8-minute rule, but LiveKit on the master didn't answer for 20+ minutes (once, not for 35);
  - Daphne Pearl tried to join "Vijendra singh – Journey Coach" 6 times between 14:58 and 15:01 IST: "fetch failed" each time.
- **starlabs-test, 6 Dec:** same pattern, plus the Join Call → "Getting a video server ready…" bounce the operator saw.
- **The call page let people in on the time rule alone,** so it showed Join Call when no join could work.

## Decisions
| Decision | Why |
|---|---|
| Backend writes `master.service` (`up` / `down` / `unknown`) and forces `media.instanceStates.ready = 0` while it is `down` | The app already waits on `ready`; making the backend's `ready` honest fixes every reader at once. `timeReady` keeps the old time count for debugging. |
| `unknown` (a function without LiveKit secrets) keeps the time rule | Never worse than before. All five status writers now have the LiveKit secrets anyway. |
| New `ociStatusCheck`: asks LiveKit only (no Oracle calls), at most once per 20 s | The status is otherwise refreshed every 5 min or on an Oracle VM event, and LiveKit coming up is neither. Oracle calls were avoided because production has hit "Too many requests". `media.readyAt` (ms) lets it recount the time rule without Oracle. |
| The page asks every 30 s, only while `serverstarting` on a running OCI master | Join appears within ~30 s of LiveKit answering. A stopped master or AWS is untouched. |
| Text "The video server is starting up…" (`lkj-server-service-down`) when `service == 'down'` | Tells the person the machine is on and the video service is the slow part. |
| Nothing else reads the doc's `ready` in the functions (capacity counts nodes itself) | Checked, so a down LiveKit can't make the job order more servers. |

## Not fixed here
- **Why LiveKit on the OCI master takes 20+ minutes (or never comes up) after a start.** That needs SSH on the master.
- **The idle cleanup closing a room whose host is waiting** (operator: not now).

## Verification (2026-12-09)
- Functions: rule tests 7/7, run from the scratchpad (the repo has no unit-test folder): up / down / unknown, timeout, no credentials, recount. The module loads and exports `ociStatusCheck`.
- App: dev build; ready-check + call-feedback unit specs 11/11.
- Hub (uncommitted): `queue/join-livekit-server-wait.spec.ts` LKJ-02 now stubs and counts `ociStatusCheck`; new LKJ-04 (LiveKit down → own text, no pre-join; up → pre-join). Lists and type-checks. **Not run.** hook-diff: aligned.
- **NOT deployed or tried against a real server.**

## Revert guide
- **App:** in join-livekit-call remove `serverServiceDown`, `ociMasterRunning`, `lastServiceCheckAt`, `SERVICE_CHECK_EVERY_MS`, `askServiceCheck()` and its three calls, and the `lkj-server-service-down` line (restore the single title). In instance-status.service remove `checkOciService()`.
- **Functions:** see that journal.
- **Order:** removing the app part alone is safe. The backend's honest `ready` still holds Join Call back, but the page only notices at the 5-minute refresh.
