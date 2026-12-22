# Participant Video Ask usability — approved plan (2026-12-19)

Source: artifact "Video Ask team backend · before and after" (18 Dec 2026). Plan page: https://claude.ai/artifact/D4wYxqvrzuveRjNCg9LQ2U
Approved step by step by the operator on 19 Dec 2026. Website only — **no Flutter release, no new cloud functions**.

| Step | Screen | Size | e2e suite |
|---|---|---|---|
| 1 Answers page | `/participantvideoask` → `src/app/participant-videoask/**` | ~4 d | `profiles` |
| 2 Reviewing | same | ~4 d | `profiles` |
| 4 Templates | `/createarenavideoasktemplate` → `src/app/content/arena-video-ask-input/**` | ~3 d | `content` |

Order: 1 → 2; 4 can run beside 2. **Dropped:** 3 (not sent, reminders, record again, event warnings), 5 (transcripts, captions, word search), 6 (Team view, phone layout, telemetry).

## Step 1 — Answers page

| Area | Rule |
|---|---|
| Loading | No composite indexes. Opens on the **last 30 days**, every answer in range, paged in memory (5/10/25/50, default 25). A wider range or any filter loads more (existing one-field queries + union). The 200 cap goes. |
| Filters | One row of multi-select pills: Product or event, Participant, Delivery sequence, Template, Tags, Date (Today / 7 d / 30 d / custom). Apply on change (300 ms debounce); Search button removed; Clear all. |
| Group by (view only) | **Default: Question.** Also participant + event, participant, event, event type, delivery sequence (answers with a product only), tag, recording date, new vs existing user, conversion status. |
| Group vs window | Opening a group loads the rest of its answers even outside the date window. |
| Grouped row | Participant + event → one row, "Question 1 of N"; order from the queue-stage list or delivery-sequence steps, else upload time; repeat answer to the same question → newest counts, "2 tries"; no event → participant + `created`. |
| Export | CSV of exactly what the filters show, ids resolved to names. |
| Removed | Retry button + watcher (`requestRetry`, `retryWatch`, `isRetryVisible`, `isRetryDisabled`, `retryError`); Highlights column (`addtohighlights` stays in data); centre column → full width. Conversion status label stays. |
| Reuse | `bootstrap()` maps + `eventIndex`, `videoAskProductIds()`, `chunk()` + union/dedupe, `residual()`, `visibleOptions()` pinning, `eventPills()/narrowPills()`, `videoAskHlsUrl`, click-to-play. |
| Split | `va-answers` page, `va-filter-bar`, `va-answer-row`, `va-data.service.ts`, `va-model.ts`. |
| Data | Reads only. No writes, no new fields. |

## Step 2 — Reviewing

| Area | Rule |
|---|---|
| Reviewed | **No new field.** To review = no tags, Reviewed = at least one tag (today's Untagged / Tagged renamed), with counts and oldest wait. |
| Tags | **Exactly as today:** several ticks, "Are you sure?" popup, same three writes (answer `tags`, `participant metadata.profiletags`, `participant tag logs`). |
| Tag log | `updateVideoAsk()` adds `videoaskdocid` to every new `participant tag logs` entry. |
| View log | Button per answer; reuse `openTagHistory()` from participants-analytics (`where profileid ==`, sort in memory). Shows who, when, added/removed, tags, source. This answer's entries first, then "Earlier Video Ask tag changes for this person" (source `videoask`, no `videoaskdocid`). |
| Review one by one | Big player through To review, oldest first; tick tags beside the video, then Next; stopping keeps the position. |
| Just watch | Same player, auto-next, no tagging. |
| Team notes | Stored on the answer: `participantvideoask/{id}.notes` = array of {notes, addedby, date}. No rule change needed. Shown only on this web page. |
| Participant panel | Click a name: all their answers in order; Pre and Post side by side. **No Copy link / deep link.** |
| Player | Speed 1× / 1.5× / 2×, keys (Space, arrows, N, G), "did not load, Try again". Base: `video-player` component. |
| Roles | Everyone who can open the page reviews and tags; every action records who. |
| Data | New: `notes` array on answer docs, `videoaskdocid` on new log entries. |

## Step 4 — Templates

| Area | Rule |
|---|---|
| Tabs | Active (`active` true), Inactive (`active` false), Archived (`archived` true), with counts. Existing search + sort stay. |
| Archive / Restore | Replaces Delete. Sets `archived`, `archivedat`, `archivedby`, and `active: false`. Question file kept. Restore → Inactive. Fixes today's Delete (`onDocDelete(doc)` shadows Firestore `doc()`: it deletes the Storage file, then throws before `deleteDoc`). |
| Edit | Also question image/video, its type, the event. Warns "N people already answered this question". |
| Answer count | Count of `participantvideoask` where `videoaskid ==` (one field), linking to those answers on the Answers page. |
| Create form | Same fields as today. One active per event rule (`updateVideoAskDocUnActive`) kept. |
| App | **No change.** home.dart:872 picks `active == true && eventref == event`, so archived drops out of live events. Elsewhere the app opens templates by id (Home pending list, delivery step, queue stage, impact.dart), so assigned places and past answers keep working. |
| Not built | Sets, Copy, answer length, explanation video. Other template pickers (delivery-sequence, product-delivery, add-pending-action, workshop config v1/v2, create-challenge, queue-creation-v3) still list archived templates. |

## Risks
- Big date ranges load many answers in memory — keep the click-to-play placeholders and a large-result warning.
- `profiletags` mirror is read by 9 screens; Step 2 does not change how it is written.
- ATC collections are not touched.
