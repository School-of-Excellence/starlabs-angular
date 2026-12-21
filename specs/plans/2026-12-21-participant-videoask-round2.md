# Participant Video Ask — round 2 (approved 2026-12-21)

Source: Slack "Participants VideoAsk – Feature Enhancements & Bug Fixes" (8 points) + operator: bring back Retry.
Branch: feature/participant-videoask (after 999c242a). Journal: specs/journals/2026-12-19-participant-videoask-usability-plan.md.

| # | Ask | What changes | Data |
|---|-----|--------------|------|
| 0 | Retry, as before | Old Retry under a failed / not-converted video: in the row, the player and the failed list (8a). Writes only `hlsstatus: 'retry'` in a transaction; greyed until the server finishes; error line on failure. | Old code from charan-release (`requestRetry`, `isRetryVisible`). |
| 1 | Auto pause | One video at a time: starting any video pauses the others. | — |
| 2 | Play/Pause in small view | Row player: own Play/Pause button + thin progress bar; click toggles. | — |
| 3 | Two-step filter | **Type** (Live Event · Queue Event · DFU Product · Workshop · App Action Pending) → second pill listing only that type. App Action Pending = answers linked to nothing (no event, queue, workshop or product); no second pill. | — |
| 4 | Series order | One row per participant per series, questions in Queue / DFU order; Next + auto-next when a video ends (row and player). | Queue stages; product's delivery sequence. |
| 5 | No replay on return | Row videos never start by themselves; leaving / paging stops them. | — |
| 6 | DFU series filter | Type DFU Product → product → **Video Ask** pill with that product's series (CTD Pre VideoAsk, …). | Answer `productref` → `productToDeliverySequence` delivery activities; series = its Video Ask steps, named by the step `label`. |
| 7 | Queue stage filter | Queue → **Stage** pill with its Video Ask stages. | `queue generation.stageproperty` (actiontype videoask). |
| 8a | Conversion failed | Summary card: failed conversions, **all time**, server count; click lists them with Retry. | `hlsstatus == 'failed'`, single field, no index. |
| 8b | Recorded, not received | **Parked** (needs an app change: the app saves the answer only after the upload). | — |

Order: 0, 1, 2, 5 → 3, 6, 7 → 4 → 8a.
