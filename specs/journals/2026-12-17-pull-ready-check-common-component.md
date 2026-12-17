# 2026-12-17 — Pull the common Ready check from `feature/join-ready-check` into `manoja-development`

Operator asked for `charan-development`; it had nothing new (last commit 2026-07-01, already contained). The wanted
code was one commit on `feature/join-ready-check`, confirmed by the operator: `dfe919b3` → cherry-picked as `afc78d17`.

## Why one commit and not a merge
The older commits of that branch reached us earlier as copies (via `charan-release`), so a merge conflicts in 7 call
files. Our `ready-check` folder equalled the commit's parent, so the cherry-pick applied cleanly in code.

## Conflict
`specs/journals/2026-12-06-recording-names.md` (modify/delete): left out. It belongs to the call recording page,
which was never on this branch.

The WHY of the feature: `2026-12-16-ready-check-common-component.md`, `2026-12-09-oci-ready-means-livekit-answers.md`.

## Verification
- `ng build --configuration development`: passes. LiveKit unit specs: 59/59.
- **Not done:** real camera / mic, a real call, e2e suite, whether `speedProbe` and `ociStatusCheck` are deployed.

## Pending
- Deploy `speedProbe` and `ociStatusCheck` (starlabs-cloud-function `feature/oci-ready-livekit`) before this goes live.
- Asked for and not in the commit: room noise, voice clarity, too quiet / too loud, face centred / too near / too far.

## Revert guide
`git revert afc78d17`
