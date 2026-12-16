# 2026-12-12 — Live Video Subtitles: saved videos, speaker correction, segment categories

Operator: hold the live streaming work; instead upload a video and keep its subtitles with the face-matched
speakers, let the speaker of any line be changed, and let a set of lines be marked with a category
(Consultation, Directive, Change work, Q&A, Education, Activity, Demo, Story) plus its main speakers and
participants (both multi-select, chosen from the people who speak in those lines).

## What landed (branch `feature/lvs-video-library`, from `feature-test`)

- Upload page: **Save to Saved videos** once the subtitles reach the end. Stores every line with its speaker
  in Firestore and writes `subtitles.srt` ("Name: text") to Storage, then opens the video's page. **The video
  file is not uploaded** (operator: "the video need not to be stored, only srt") — its name and size are kept,
  and the video page asks for the file from the computer to play it with the subtitles (warns if the name or
  size differ).
- `/livevideosubtitles/videos` — the list. `/livevideosubtitles/videos/:id` — the video page: player with
  captions, transcript with a speaker picker per line (people in this video, or a search over all profiles,
  optionally "change all N lines said by X"), tick lines (Shift-click for a range) → **Mark category** →
  category, main speakers, participants. Segments list with play / edit / remove. Download .srt.
- Data: `lvs_videos/{id}`, `/lines/{l00001…}`, `/segments/{id}`; Storage `lvs_videos/{id}/subtitles.srt` only. Pure rules in `video-library.ts` (unit tested, LVL-U-1…10).

- **Marking while processing** (operator: "i need that option while processing itself"): the processing page's
  transcript has the same tick-boxes and **Mark category** dialog (shared `CategoryDialogComponent`). Marks live
  in memory and are written with the video on Save. People are keyed by face-tracker id (`pid:<n>`) until then,
  because "Unknown n" numbers can shift while processing continues; `resolveDraftSpeakers` maps them to the
  saved lines' names at save time. Changing the language / accuracy restarts the subtitles and clears marks.
  Only lines whose speaker is already decided offer people — mark after faces have reached those lines.

- **Changing speakers while processing** (operator: "i need to edit speakers while processing too"): click a
  name in the processing transcript → the same "Who said this?" box as the saved page (now the shared
  `SpeakerPickerComponent`). One line, or "change all N lines said by X (and their later lines)": that renames
  the face-tracker person, so lines worked out later follow too. A one-line fix always wins over a rename.
  Corrections show at once in the transcript and caption, and are saved with the video (`edited`, with
  `autoSpeaker` = what face matching said). Turning names off or restarting clears them (tracker ids change).

- **Projects, like a video editor** (operator: "it should be as a session even when i restart my laptop … when
  i move that file … it should show the video is missing"): every video opened on the processing page is a
  project in this browser's IndexedDB (`project-store.ts`): the lines, what's been transcribed, each decided
  speaker (with corrections), categories, the playhead, the settings — and a File System Access handle to the
  video (Chrome / Edge; the same mechanism the live recorder uses). Autosaved every ≤2 s and on leaving.
  Reopening restores it exactly and carries on processing from there; decided lines are kept as they were
  ("frozen"), new people continue the Unknown numbering. If the file was moved / renamed / deleted the project
  shows **Video missing** with **Locate video** (warns if the picked file isn't the same one). Browsers without
  file handles ask for the file on reopen. Changing language / accuracy now asks first (it re-transcribes).
- **Update with name + optional event** (operator: "when i tell to update, it should update the srt file and the
  categories and it should ask for the video name … mapped to event … from event collection"): the dialog asks
  the video name and lets you pick an event from `event collection` (by `start_date`, newest first). The first
  save creates the saved video; later ones replace its lines, categories and .srt (same id). The video doc gets
  `eventId` / `eventName` / `eventref` (a reference, as the rest of the app does); each category gets `eventId`.
- **Who and when** (operator: "it should store who and when stored this"): video `createdBy/At`,
  `updatedBy/At`, `srtSavedBy/At`; categories `createdBy/At` + `updatedBy/At`; lines `editedBy/At`; .srt custom
  metadata `savedByUid/Name/At`; and an append-only `lvs_videos/{id}/history` (saved, updated, speaker changed,
  category added/changed/removed — by, at, details). Shown on the saved list and page.

- **Playback** (operator: "when the face models is not ready dont allow to play video and on the video wherever
  i click, it should pause and play"): with names on, play is held while the face models load ("Plays as soon
  as the face models are ready") and starts by itself once they are. A click anywhere on the picture plays /
  pauses (processing page and saved page); the video's own control bar and buttons over the video are left
  alone. Checked with real clicks: picture toggles, control-bar play toggles once.

- **Project folders** (operator: "if we create as project folder and store … accessed … between browsers and
  laptops also" → "yes build the project folder version"; "if i transfer the project in the hard disk i can
  reopen it in another device also right?"): a new video asks "Where should this project be kept?" → a folder
  (the video's own, or a new one: the video is copied in, with progress). The folder holds the video,
  `<video>.lvs.json` (the project, autosaved) and `<video>.srt` (kept up to date). The video is found by NAME in
  the folder, so the folder can be moved / copied to a hard disk / synced and opened anywhere (Chrome / Edge) with
  "Open project folder". The browser's IndexedDB copy is now the recent list + handles; on open the folder wins
  unless this browser's copy is newer. States: video missing from the folder → Locate video (copied back in);
  folder moved / deleted → Find folder (matched by project id). "Only in this browser" stays as the fallback
  (and for Safari / Firefox), with "Keep in a folder" to move one later. Removing a folder project from the
  list never touches its files.

## Why it is shaped this way

- **One doc per line**, not one array: a speaker fix writes only the lines it touches, and a 1-hour video is
  ~1,000 lines — far under any limit either way, so the cheaper edit wins.
- **Unknown people keep a stable key** (`person:<n>`, "Unknown n") across all their lines, so naming them once
  ("change all lines") fixes every line, the .srt, and every segment that lists them (`renameInSegment`).
- **`autoSpeaker` is kept** next to `speaker`: what face matching said survives a correction, so matcher
  accuracy can be measured against reviewers' fixes later.
- **A line belongs to at most one segment**; tagged lines are locked in the transcript and changed from the
  segment (edit / remove). Overlapping categories were not asked for and would make the per-line badge ambiguous.
- **Main speakers and participants never overlap** — ticking someone in one list unticks them in the other;
  a segment needs a category and at least one main speaker. Participants are optional (a Story may have none).
- **Save needs complete subtitles**: processing happens while the video plays in the browser, so the button
  stays off until speech reaches the end. Faces may cover less; the dialog says how much.
- The video record is written **last**, so the list never shows a video whose upload failed.
- Segments carry `mainSpeakerKeys` / `participantKeys` flat arrays so "segments where X is main speaker"
  is one `array-contains` query later.

## Verified

- `tsc` (app) clean; unit specs 39/39 (20 new).
- End to end on the local emulator (Firestore + Auth + Storage), real browser: 45 s multi-cam clip → saved
  (8 lines, Unknown 1–4) → renamed Unknown 2 on all 4 lines and one line singly → marked Q&A with main +
  participants (refused without a main speaker; main/participant exclusive) → renamed Unknown 1 → the segment
  followed → reload: lines, segment and the stored .srt all updated → edit to Education, add Story, remove it.
  After dropping the upload: a new save left only `subtitles.srt` in Storage; the page played the local file
  with captions, and a file with another name got the mismatch warning.
  Marking while processing: 3 lines marked Consultation mid-run → saved with the video → shown on the saved
  page with the line badges, stored as `person:1` / `l00001–l00003`.
  Speakers while processing: line 2 → a searched profile, then "change all" Unknown 1 → another profile while
  processing; a line decided afterwards followed the rename; saved lines, `autoSpeaker`, `edited` and the .srt
  all matched; the saved page's (shared) picker still re-assigns.

## Pending / not done

- **Production rules**: Firestore and Storage rules live in the Firebase console, not this repo. `lvs_videos`
  (Firestore) and `lvs_videos/**` (Storage, the .srt) must be readable/writable by signed-in staff before this works there.
- e2e suite coverage in starlabs-e2e-tests (hook prefixes `lvl`, `lvv`; `lvs-save*` on the upload page)
  before pushing.
- A long video must be played through in the browser before saving; server-side processing (the GPU worker
  in the live-video plan) would remove that.
- The profile search loads all face profiles once per browser session (same cache as the upload page).

- Projects (emulator, 2026-12-12): new project from a file handle → fixed a line, marked Story → page reload →
  listed with 100% / 8 lines / 1 category → Open restored names, the fix, the category, position 0:14 without
  re-transcribing; later lines became Unknown 4/5; "change all" on a restored person worked. Save with event
  "Bangalore Retreat" → doc had title, event fields + `eventref`, created/updated/srtSaved by+at, segment
  `eventId`, srt metadata, history "saved". Update (one speaker, event → "Delhi Talk") → 8 lines (replaced, not
  added), created kept, updated moved, history "updated". File deleted → list shows "Video missing" + Locate.
  Not exercised: the system file picker itself (needs a click in a native dialog) — tested with a handle from
  the browser's private file area instead. The Claude in-app browser has no file picker API, so there it falls
  back to asking for the file.
- Project folders (emulator; the in-app browser has no folder picker, so the pickers were pointed at folders in
  the browser's private file area — the app code path is the same): new project → video copied into the folder,
  project file written; a speaker fix reached the .lvs.json and the .srt; folder copied to an "External disk",
  this browser's projects wiped ("another device") → Open project folder restored everything (fix, 100%,
  position) with no re-transcribing; video deleted from the folder → "Video missing … isn't in the folder" →
  Locate video copied it back and opened; folder deleted → "Project folder missing" → Find folder reopened it;
  "Only in this browser" → "Keep in a folder" moved it. Not exercised: Chrome's real folder picker / permission
  prompt, and Google Drive sync itself.

## Editor redesign, project names (later on 12 Dec)

- Removed "Only in this browser". Without folder support (Safari/Firefox) the start screen says projects need Chrome or Edge; old browser-only projects still show "Keep in a folder".
- Start screen: "New project" and "Open project folder" tiles, drop a video anywhere, and a Recent projects table (name, folder, progress, status chip, last edited, Open / Locate / Find folder / remove).
- New project dialog: 1 project name, 2 video, 3 location (main folder), 4 settings. A subfolder named after the project (made safe by `safeFolderName`) is created in the location and the video is copied into it. If that subfolder already holds this video's project, it is reopened; if it holds anything else, the dialog asks for another name.
- Editor fills the window: toolbar (← Projects, name + folder, autosave state, Settings popover, View saved, Save to library / Update), video, timeline (ruler, category bands, subtitle blocks coloured by speaker, processed shading, faces row, playhead, click/drag to seek), side panel with Transcript / Categories tabs, status bar (subtitles %, faces %, lines, speakers, categories, model, time).
- Live camera button commented out on the start screen for now.
- Checked: tsc clean; unit tests 40/40 (LVP-U-5 for folder names); emulator browser check of start screen, new project with name → `My Projects/Bangalore Retreat Day 1/` with video + project file, same name reopens, name clash error, category band, timeline seek, settings menu.

## Missing subtitles (later on 12 Dec)

- Save to library needs the whole video transcribed; subtitles only run about 60 s ahead of the playhead, so skipped parts stayed empty with no way to see them.
- `missingRanges(done, total)` lists the gaps (gaps of 100 ms or less ignored); `canSave` is now "no missing parts".
- Toolbar shows "⚠ Subtitles missing · n parts" while any are missing. Its menu lists each part (click to jump there) and "Fill all missing parts", which transcribes the gaps in the background without playing (`filling` lets `pump` take gaps anywhere; it stops itself when none are left). Missing parts are striped red on the timeline.
- Checked: unit tests 41/41 (LVL-U-17); emulator: seeked to 0:30 before the model loaded → missing 0:00–0:30, Save disabled; Fill with the video paused → 100%, Save enabled, video stayed paused.

## Faces must be 100% too (later on 12 Dec)

- With names on, Save to library also needs every part checked for faces (`faceMissing`). The toolbar button reads "⚠ Missing · subtitles n parts · faces n parts"; its menu lists both kinds of gap (click to jump), and missing face parts are striped red on the faces row of the timeline.
- "Fill all missing parts" now also fills face gaps: the face loop takes gaps anywhere while filling (it reads its own copy of the video, so the main video stays paused). Filling stops when both are done.
- Face progress is kept in the project (`facesDone` in the project file / IndexedDB). On reopen it counts only where lines are already transcribed (decided); elsewhere faces are checked again for the new lines. The Recent projects progress uses the lower of subtitles and faces. Note: after reopening, the face box isn't drawn over parts analysed in an earlier session (the names are kept).
- Checked: unit tests 42/42 (LVP-U-6); emulator: seek to 0:30 → subtitles and faces missing 0:00–0:30, Save disabled; Fill (paused) → both 100%, Save enabled; close + reopen → still 100%, "Ready to save", Save enabled.

## Saved videos: filter by category and event (later on 12 Dec)

- Each saved video now records `categories` (distinct category ids, in the CATEGORIES order) on `lvs_videos/{id}`: written on save/update, and refreshed with `segmentCount` whenever a category is added, changed or removed on the saved video page.
- Older videos without the field: the list reads their `segments` to work it out (read-only; nothing is written back).
- Saved videos page: category chips (multi-select; a video matches any chosen category; each chip shows how many videos have it within the event filter), an event dropdown (all / each linked event with counts / no event), "n of m videos", Clear filters, and a "no match" message. Each row shows its category tags next to the event. Filters are kept in the address (`?categories=story,demo&event=<id>`), so coming back from a video keeps them.
- Checked: tsc clean; unit tests 43/43 (LVL-U-18); emulator with 5 seeded videos (one older, categories only in segments): story+demo → 2, + Retreat → 1, Retreat only → 2, Directive in Retreat → no match, No event → 2, reload keeps the filters. Not checked in the browser: the categories field refreshing after editing a category on a saved video (code path only).

## Saved videos: speaker filter, matching subtitles, new tab (later on 12 Dec)

- Each saved video records who speaks in it: `speakers` ({id, name} of profiles, most lines first) and `speakerIds` (for array-contains queries later). Written on save/update and refreshed when a speaker is changed on the saved video page. Older videos without it: the list works it out from their lines (read-only). Unknown speakers aren't listed — "Unknown 1" means a different person in every video.
- Speaker filter: "+ Any speaker" opens a searchable list of people with how many videos each (within the other filters); chosen people show as removable chips; a video matches if any chosen person speaks. Kept in the address (`speakers=`).
- With a category or speaker filter on, each video lists its matching subtitles (`matchingLines`: in a chosen category's segment AND said by a chosen person, when both are on): time, speaker, category, text; first 5 then "Show all n"; the count line adds "· n subtitles". Clicking one opens the saved video at that line (`?line=`): highlighted, scrolled to, and the video seeks there when the file is opened.
- "Saved videos" on the start screen and "View saved" in the editor open in a new tab (target=_blank; Angular leaves the click to the browser).
- Checked: tsc clean; unit tests 45/45 (LVL-U-19, U-20); emulator with seeded lines/segments: Ravi → 3 videos / 5 subtitles (incl. the older video via its lines), Ravi + Q&A → 1 subtitle, Story + Demo → 2 videos / 6 subtitles, clicking a subtitle opened v1 at 0:30 highlighted. New tab: link has target=_blank and the click isn't intercepted; the in-app browser has no separate tabs, so not seen opening one.

## Saved videos: participant filter, Categories tab (later on 12 Dec)

- Each saved video records `participants` / `participantIds` (profiles marked as participants in its categories), written on save/update and refreshed with the categories when one is added, changed or removed (and after "change all" renames people in categories). Older videos: worked out from their segments when the list loads.
- Participant filter next to Speaker (same searchable list; shared code for both). With it on, the matching subtitles are the lines of categories where a chosen person is a participant (combined with category / speaker filters). Rows show "👥 participants".
- New tab "Categories by participant" (`?view=categories`): every marked category of the filtered videos, grouped by participant (a category with several participants is under each; categories without a profile participant last). Each group: name, "n categories in m videos", per-category counts; each entry: category, video (opens at its first line), time range, event, main speakers, participants, and "Show subtitles (n)".
- Bug fixed on the way: the "No event" count went missing while reworking the people filters (`noEventCount is not a function`, reported from 4341).
- Checked: tsc clean; unit tests 47/47 (LVL-U-21, U-22); emulator: Meera → 1 video, 6 subtitles; Categories tab → 5 categories in 4 groups (Asha, Meera, Ravi, no profile), subtitles open under an entry.

## Saved videos: main speaker filter (later on 12 Dec)

- Each saved video also records `mainSpeakers` / `mainSpeakerIds` (profiles marked as main speaker in its categories), alongside participants; older videos work it out from their segments.
- "Main speaker" filter between Speaker and Participant (`?main=`). It narrows the videos, the matching subtitles (lines of categories with a chosen main speaker) and the Categories tab (only categories with a chosen main speaker). Rows show "🎤 main speakers".
- Meaning of the three people filters: Speaker = who says a subtitle line (face matching / your corrections, per line); Main speaker and Participant = who you marked on a category.
- Checked: tsc clean; unit tests 48/48 (LVL-U-23); emulator: main speaker Ravi → Bootcamp demo, 2 subtitles, Categories tab shows only that Demo category (under its participant Asha).
- Renamed the "Speaker" filter to "Said by" (button "+ Anyone"; row tooltip "Said by: …") so it isn't confused with Main speaker.
- Then merged: only two people filters, **Main speaker** and **Participant** (as Charan described the roles). Main speaker = says subtitle lines OR is marked main speaker on a category; its list is both sets combined. Matching subtitles: lines they say plus lines of categories they lead; Categories tab: categories they lead or speak in. Old `?speakers=` links fold into `?main=`. Rows show one "🎤" list.
- Checked: tsc clean; unit tests 48/48 (LVL-U-23 updated); emulator: Main speaker Ravi → 3 videos, 5 subtitles; Categories tab → the Demo he leads, the Q&A he speaks in, the older Directive.

## Correct the words of a subtitle (16 Dec)

- Two more categories before this: Breakthrough, Check with A&H (`c4ee623e`).
- A pencil on every line, in the project editor and on a saved video's page, opens the words for editing in place (`LineTextEditorComponent`). Enter or clicking elsewhere saves, Esc cancels, empty text can't be saved, "Restore original" puts the transcribed words back. The video pauses and the transcript stops following while a line is open.
- The transcribed words are kept as `autoText` (on the caption in the project file, and on `lvs_videos/{id}/lines/{lineId}`); null / missing = never corrected. `edited` still means the speaker was changed. Lines show "edited" for either, with the original words in the tooltip.
- Project editor: the caption object is changed in place, because speakers and categories hold on to lines by identity. Corrected lines are never replaced when neighbouring parts are transcribed. Changing the language or accuracy still clears everything, and its warning now says so.
- Saved video page: `setText` writes the line, rewrites the .srt and adds "text changed" (from, to) to the history. If saving fails, the box stays open with what was typed.
- As for speakers, "Update" from the project replaces corrections made on the saved video's page (the dialog already warns).
- Checked: tsc clean; unit tests 49/49 (LVL-U-24); emulator browser check of both pages (24 checks: database, .srt, history, project file, reload, failed save, box height).
