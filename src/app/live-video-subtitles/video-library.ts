/**
 * Saved videos ("video library"): an uploaded video kept with its subtitles,
 * the speaker of every line (face-matched, then corrected by hand) and the
 * segments a reviewer marks with a category, main speakers and participants.
 *
 * Pure logic only — Firestore / Storage I/O lives in video-library-store.ts.
 *
 * Storage layout:
 *   Firestore  lvs_videos/{videoId}                 SavedVideo
 *              lvs_videos/{videoId}/lines/{lineId}  SavedLine  (l00001, l00002, … in time order)
 *              lvs_videos/{videoId}/segments/{id}   Segment
 *   Storage    lvs_videos/{videoId}/subtitles.srt   "Name: text" per line, rewritten on every speaker change
 *
 * The video file is not uploaded (operator, 2026-12-12): only its name and
 * size are kept, and the video page opens the file from the computer.
 */
import { toSrt } from './captions';

export const VIDEOS = 'lvs_videos';

export type CategoryId =
  | 'consultation'
  | 'directive'
  | 'change_work'
  | 'qa'
  | 'education'
  | 'activity'
  | 'demo'
  | 'story'
  | 'breakthrough'
  | 'check_with_ah';

/** In the order the operator listed them. */
export const CATEGORIES: readonly { id: CategoryId; label: string }[] = [
  { id: 'consultation', label: 'Consultation' },
  { id: 'directive', label: 'Directive' },
  { id: 'change_work', label: 'Change work' },
  { id: 'qa', label: 'Q&A' },
  { id: 'education', label: 'Education' },
  { id: 'activity', label: 'Activity' },
  { id: 'demo', label: 'Demo' },
  { id: 'story', label: 'Story' },
  { id: 'breakthrough', label: 'Breakthrough' },
  { id: 'check_with_ah', label: 'Check with A&H' },
];

export function categoryLabel(id: string): string {
  return CATEGORIES.find((c) => c.id === id)?.label ?? id;
}

/**
 * Who said a line. `key` is the profile id for a recognised profile, or
 * `person:<n>` for someone the face matcher saw but could not name (the same
 * key on every line that person said, so renaming them can cover them all).
 */
export interface SpeakerRef {
  key: string;
  profileId: string | null;
  name: string;
  imageUrl: string | null;
}

export interface SavedLine {
  id: string;
  index: number;
  startMs: number;
  endMs: number;
  text: string;
  speaker: SpeakerRef | null;
  /** What face matching said when the video was saved (kept after a correction). */
  autoSpeaker: SpeakerRef | null;
  /** The speaker was changed by hand. */
  edited: boolean;
  /** The words as transcribed, when `text` was corrected by hand (missing on older videos). */
  autoText?: string | null;
}

export interface Segment {
  id: string;
  category: CategoryId;
  lineIds: string[];
  startMs: number;
  endMs: number;
  mainSpeakers: SpeakerRef[];
  participants: SpeakerRef[];
}

export interface SavedVideo {
  id: string;
  title: string;
  fileName: string;
  contentType: string;
  /** Storage path of an uploaded copy — empty: videos are no longer uploaded. */
  videoPath: string;
  srtPath: string;
  sizeBytes: number;
  durationMs: number;
  language: string | null;
  lineCount: number;
  createdAtMs: number;
  createdBy: Who | null;
  /** Last save / update / edit (falls back to the creation). */
  updatedAtMs: number;
  updatedBy: Who | null;
  /** When and by whom the .srt was last written. */
  srtSavedAtMs: number;
  srtSavedBy: Who | null;
  /** Optional link to an event in "event collection". */
  eventId: string | null;
  eventName: string | null;
  /** Categories marked on the video (distinct); null = not recorded on older videos. */
  categories: string[] | null;
  /** Profiles who speak in the video (most lines first); null = not recorded on older videos. */
  speakers: VideoSpeaker[] | null;
  /** Profiles marked as participants in the video's categories; null = not recorded on older videos. */
  participants: VideoSpeaker[] | null;
  /** Profiles marked as main speakers in the video's categories; null = not recorded on older videos. */
  mainSpeakers: VideoSpeaker[] | null;
}

/** A profile who speaks in a saved video. */
export interface VideoSpeaker {
  id: string;
  name: string;
}

/** Who did something (the signed-in user). */
export interface Who {
  uid: string;
  name: string;
}

/** Events live in this collection (shared with the rest of the app). */
export const EVENTS = 'event collection';

export interface EventOption {
  id: string;
  name: string;
  /** Start date (ms), 0 when unknown. */
  startMs: number;
}

/** Events whose name contains `q` (any case), newest first, at most `max`. */
export function filterEvents(list: EventOption[], q: string, max = 50): EventOption[] {
  const t = q.trim().toLowerCase();
  return (t ? list.filter((e) => e.name.toLowerCase().includes(t)) : list).slice(0, max);
}

/** A line as it comes out of the upload page, before it has an id. */
export interface LineDraft {
  startMs: number;
  endMs: number;
  text: string;
  speaker: SpeakerRef | null;
  /** What face matching said, when the speaker was corrected while processing. */
  autoSpeaker?: SpeakerRef | null;
  edited?: boolean;
  /** The words as transcribed, when they were corrected while processing. */
  autoText?: string | null;
}

/** A line's words on one line: breaks and extra spaces would spoil the .srt. */
export function cleanLineText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** `line` with corrected words; the transcribed ones are kept (and dropped again when put back). */
export function correctText(line: { text: string; autoText?: string | null }, text: string): { text: string; autoText: string | null } {
  const now = cleanLineText(text);
  const auto = line.autoText ?? line.text;
  return { text: now, autoText: now === cleanLineText(auto) ? null : auto };
}

export function lineId(index: number): string {
  return 'l' + String(index + 1).padStart(5, '0');
}

export function profileSpeaker(profileId: string, name: string, imageUrl: string | null): SpeakerRef {
  return { key: profileId, profileId, name: name || 'Unnamed profile', imageUrl };
}

/** Someone seen but not recognised; `n` numbers them in order of first appearance. */
export function unknownSpeaker(n: number): SpeakerRef {
  return { key: `person:${n}`, profileId: null, name: `Unknown ${n}`, imageUrl: null };
}

/** Lines ready to store: ids, index, and the face-matched speaker kept as `autoSpeaker`. */
export function toSavedLines(drafts: LineDraft[]): SavedLine[] {
  return drafts.map((d, i) => ({
    id: lineId(i),
    index: i,
    startMs: Math.round(d.startMs),
    endMs: Math.round(d.endMs),
    text: d.text.trim(),
    speaker: d.speaker,
    autoSpeaker: d.autoSpeaker !== undefined ? d.autoSpeaker : d.speaker,
    edited: d.edited ?? false,
    autoText: d.autoText ?? null,
  }));
}

/** SubRip text with the speaker's name in front of each line ("Name: text"). */
export function savedSrt(lines: SavedLine[]): string {
  return toSrt(
    lines.map((l) => ({
      startMs: l.startMs,
      endMs: l.endMs,
      text: l.speaker ? `${l.speaker.name}: ${l.text}` : l.text,
    })),
  );
}

export interface PersonCount {
  speaker: SpeakerRef;
  lines: number;
}

/** Everyone who speaks in `lines`, most lines first (no-speaker lines left out). */
export function peopleIn(lines: SavedLine[]): PersonCount[] {
  const by = new Map<string, PersonCount>();
  for (const l of lines) {
    if (!l.speaker) continue;
    const p = by.get(l.speaker.key);
    if (p) p.lines++;
    else by.set(l.speaker.key, { speaker: l.speaker, lines: 1 });
  }
  return [...by.values()].sort((a, b) => b.lines - a.lines || a.speaker.name.localeCompare(b.speaker.name));
}

/**
 * Lines to change when `line`'s speaker becomes someone else: just that
 * line, or (`all`) every line with the same current speaker.
 */
export function linesToReassign(lines: SavedLine[], line: SavedLine, all: boolean): SavedLine[] {
  if (!all || !line.speaker) return [line];
  const key = line.speaker.key;
  return lines.filter((l) => l.speaker?.key === key);
}

/** `lines` with `ids` given speaker `to` (marked edited). */
export function reassign(lines: SavedLine[], ids: Set<string>, to: SpeakerRef | null): SavedLine[] {
  return lines.map((l) => (ids.has(l.id) ? { ...l, speaker: to, edited: true } : l));
}

/**
 * A segment's people after speaker `fromKey` became `to` everywhere: the
 * reference is swapped (or dropped when `to` is null, or already listed).
 */
export function renameInSegment(seg: Segment, fromKey: string, to: SpeakerRef | null): Segment {
  const swap = (list: SpeakerRef[]): SpeakerRef[] => {
    const out: SpeakerRef[] = [];
    for (const s of list) {
      const next = s.key === fromKey ? to : s;
      if (next && !out.some((o) => o.key === next.key)) out.push(next);
    }
    return out;
  };
  const mainSpeakers = swap(seg.mainSpeakers);
  const mainKeys = new Set(mainSpeakers.map((s) => s.key));
  return { ...seg, mainSpeakers, participants: swap(seg.participants).filter((s) => !mainKeys.has(s.key)) };
}

/**
 * Checkbox selection with shift-click: a plain click toggles `id`; a
 * shift-click selects every line from the last clicked one (`anchor`) to `id`.
 * Lines in `locked` (already in a segment) are never selected.
 */
export function toggleSelection(
  selected: ReadonlySet<string>,
  order: string[],
  id: string,
  anchor: string | null,
  shift: boolean,
  locked: ReadonlySet<string> = new Set(),
): Set<string> {
  const out = new Set(selected);
  if (locked.has(id)) return out;
  const a = anchor === null ? -1 : order.indexOf(anchor);
  const b = order.indexOf(id);
  if (shift && a >= 0 && b >= 0) {
    const [from, to] = a < b ? [a, b] : [b, a];
    for (let i = from; i <= to; i++) if (!locked.has(order[i])) out.add(order[i]);
    return out;
  }
  if (out.has(id)) out.delete(id);
  else out.add(id);
  return out;
}

/** Time span of the given lines (in `lines` order). */
export function spanOf(lines: SavedLine[], ids: ReadonlySet<string>): { startMs: number; endMs: number } | null {
  let startMs = Infinity;
  let endMs = -Infinity;
  for (const l of lines) {
    if (!ids.has(l.id)) continue;
    startMs = Math.min(startMs, l.startMs);
    endMs = Math.max(endMs, l.endMs);
  }
  return startMs === Infinity ? null : { startMs, endMs };
}

/** Why a segment can't be saved yet, or null when it can. */
export function segmentProblem(
  lineCount: number,
  category: CategoryId | null,
  main: SpeakerRef[],
  participants: SpeakerRef[],
): string | null {
  if (!lineCount) return 'Select the lines first.';
  if (!category) return 'Pick a category.';
  if (!main.length) return 'Pick at least one main speaker.';
  const keys = new Set(main.map((s) => s.key));
  if (participants.some((p) => keys.has(p.key))) return 'Someone is both a main speaker and a participant.';
  return null;
}

/** Line id → its segment (a line belongs to at most one). */
export function segmentByLine(segments: Segment[]): Map<string, Segment> {
  const m = new Map<string, Segment>();
  for (const s of segments) for (const id of s.lineIds) m.set(id, s);
  return m;
}

export function fmtMs(ms: number): string {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return (h ? `${h}:` : '') + `${mm}:${String(s).padStart(2, '0')}`;
}

export function initialsOf(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** A category marked before the video is saved: its lines by position in the saved order. */
export interface DraftSegment {
  lineIndexes: number[];
  category: CategoryId;
  mainSpeakers: SpeakerRef[];
  participants: SpeakerRef[];
}

/** Draft segments as stored segments of `lines` (ids, time span; empty ones dropped). */
export function segmentsForSave(drafts: DraftSegment[], lines: SavedLine[]): Omit<Segment, 'id'>[] {
  const out: Omit<Segment, 'id'>[] = [];
  for (const d of drafts) {
    const ids = d.lineIndexes.filter((i) => i >= 0 && i < lines.length).sort((a, b) => a - b).map((i) => lines[i].id);
    const span = spanOf(lines, new Set(ids));
    if (!span) continue;
    out.push({ category: d.category, lineIds: ids, ...span, mainSpeakers: d.mainSpeakers, participants: d.participants });
  }
  return out;
}

/**
 * Swap the processing page's speaker refs (keyed by face-tracker person,
 * `pid:<n>`) for the refs the saved lines use. Someone no saved line names
 * any more still keeps their name, under a key of their own.
 */
export function resolveDraftSpeakers(list: SpeakerRef[], byPerson: Map<string, SpeakerRef>): SpeakerRef[] {
  const out: SpeakerRef[] = [];
  for (const s of list) {
    const r = byPerson.get(s.key) ?? (s.profileId ? s : { ...s, key: `gone:${s.key}` });
    if (!out.some((o) => o.key === r.key)) out.push(r);
  }
  return out;
}

/**
 * While processing, a speaker is a "live key": `pid:<n>` for a face-tracker
 * person, `prof:<profileId>` for a profile chosen by hand, `ref:<key>` for a
 * speaker restored from a project. Any key can be renamed to another
 * (`renames`), which can itself be renamed — this follows the chain to the key
 * that finally names them (a loop stops).
 */
export function resolveLiveKey(key: string, renames: ReadonlyMap<string, string>): string {
  let k = key;
  const seen = new Set<string>();
  while (!seen.has(k)) {
    seen.add(k);
    const next = renames.get(k);
    if (next === undefined) break;
    k = next;
  }
  return k;
}

/**
 * "Change all lines said by `from`" → `target`: every key in `keys` that now
 * resolves to `from` is renamed to `target`, and `target` itself stops being
 * renamed (it is now the final name — so renaming back undoes a rename).
 */
export function renameAll(
  renames: ReadonlyMap<string, string>,
  keys: Iterable<string>,
  from: string,
  target: string,
): Map<string, string> {
  const out = new Map(renames);
  const hits = [...new Set(keys)].filter((k) => resolveLiveKey(k, renames) === from);
  out.delete(target);
  for (const k of hits) if (k !== target) out.set(k, target);
  return out;
}

/** Height of the browser's own control bar at the bottom of a <video>. */
const CONTROL_BAR_PX = 48;

/**
 * Was this click on the picture itself — not a button, link or field over it,
 * and not the video's own control bar?
 */
export function onPicture(ev: MouseEvent, v: HTMLVideoElement): boolean {
  const t = ev.target as HTMLElement | null;
  if (t?.closest('button, a, input, label, select, textarea')) return false;
  const r = v.getBoundingClientRect();
  if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top) return false;
  return v.controls ? ev.clientY < r.bottom - CONTROL_BAR_PX : ev.clientY <= r.bottom;
}

/**
 * The parts of a video not transcribed yet: gaps in `done` (any order, may
 * overlap) over [0, totalMs). Gaps of `minMs` or less are ignored.
 */
export function missingRanges(done: readonly [number, number][], totalMs: number, minMs = 100): [number, number][] {
  const out: [number, number][] = [];
  let p = 0;
  for (const [s, e] of [...done].sort((a, b) => a[0] - b[0])) {
    if (p >= totalMs) break;
    if (Math.min(s, totalMs) - p > minMs) out.push([p, Math.min(s, totalMs)]);
    p = Math.max(p, e);
  }
  if (totalMs - p > minMs) out.push([p, totalMs]);
  return out;
}

/** Saved videos filter: any of `categories` (none = all), and an event ('' = all, 'none' = no event). */
export interface VideoFilter {
  categories: ReadonlySet<string>;
  event: string;
  /** Profile ids: a video matches if any of them speaks in it (none = all). */
  speakers?: ReadonlySet<string>;
  /** Profile ids: a video matches if any of them is a participant in one of its categories (none = all). */
  participants?: ReadonlySet<string>;
  /**
   * Profile ids: a video matches if any of them is a main speaker — marked as
   * main speaker on one of its categories, or saying subtitle lines (none = all).
   */
  mainSpeakers?: ReadonlySet<string>;
}

export const NO_EVENT = 'none';

export function filterVideos(videos: SavedVideo[], f: VideoFilter): SavedVideo[] {
  return videos.filter(
    (v) =>
      (!f.categories.size || (v.categories ?? []).some((c) => f.categories.has(c))) &&
      (!f.event || (f.event === NO_EVENT ? !v.eventId : v.eventId === f.event)) &&
      (!f.speakers?.size || (v.speakers ?? []).some((p) => f.speakers!.has(p.id))) &&
      (!f.participants?.size || (v.participants ?? []).some((p) => f.participants!.has(p.id))) &&
      (!f.mainSpeakers?.size || mainPeopleOf(v).some((p) => f.mainSpeakers!.has(p.id))),
  );
}

/** A video's main speakers: marked on its categories, then those saying its lines. */
export function mainPeopleOf(v: SavedVideo): VideoSpeaker[] {
  const by = new Map<string, VideoSpeaker>();
  for (const p of [...(v.mainSpeakers ?? []), ...(v.speakers ?? [])]) if (!by.has(p.id)) by.set(p.id, p);
  return [...by.values()];
}

/** The profiles marked as main speakers in `segments`, most categories first. */
export function mainSpeakersOf(segments: { mainSpeakers?: SpeakerRef[] }[]): VideoSpeaker[] {
  return speakersOf(segments.flatMap((sg) => (sg.mainSpeakers ?? []).map((speaker) => ({ speaker }))));
}

/** Does a category have one of `ids` among `people` (no ids = yes)? */
function hasAny(people: SpeakerRef[] | undefined, ids: ReadonlySet<string>): boolean {
  return !ids.size || (people ?? []).some((p) => !!p.profileId && ids.has(p.profileId));
}

/** The profiles marked as participants in `segments`, most categories first. */
export function participantsOf(segments: { participants?: SpeakerRef[] }[]): VideoSpeaker[] {
  return speakersOf(segments.flatMap((sg) => (sg.participants ?? []).map((speaker) => ({ speaker }))));
}

/** The profiles who speak in `lines`, most lines first (unknown speakers left out). */
export function speakersOf(lines: { speaker: SpeakerRef | null }[]): VideoSpeaker[] {
  const by = new Map<string, { id: string; name: string; n: number }>();
  for (const l of lines) {
    const id = l.speaker?.profileId;
    if (!id) continue;
    const p = by.get(id) ?? { id, name: l.speaker!.name, n: 0 };
    p.n++;
    by.set(id, p);
  }
  return [...by.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map(({ id, name }) => ({ id, name }));
}

/** Everyone who speaks in the saved videos, with how many videos each, by name. */
export function speakersAcross(
  videos: SavedVideo[],
  pick: (v: SavedVideo) => VideoSpeaker[] | null = (v) => v.speakers,
): { id: string; name: string; count: number }[] {
  const by = new Map<string, { id: string; name: string; count: number }>();
  for (const v of videos)
    for (const p of pick(v) ?? []) {
      const e = by.get(p.id) ?? { id: p.id, name: p.name, count: 0 };
      e.count++;
      by.set(p.id, e);
    }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The events the saved videos are linked to, with counts, by name. */
export function eventsOf(videos: SavedVideo[]): { id: string; name: string; count: number }[] {
  const by = new Map<string, { id: string; name: string; count: number }>();
  for (const v of videos) {
    if (!v.eventId) continue;
    const e = by.get(v.eventId) ?? { id: v.eventId, name: v.eventName || v.eventId, count: 0 };
    e.count++;
    by.set(v.eventId, e);
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The distinct categories of a video's segments, in the CATEGORIES order. */
export function categoriesOf(segments: { category: string }[]): string[] {
  const have = new Set(segments.map((s) => s.category));
  return CATEGORIES.map((c) => c.id as string).filter((id) => have.has(id));
}

/** A subtitle that matches the Saved videos filters, with its category if it has one. */
export interface LineMatch {
  line: SavedLine;
  category: string | null;
}

/**
 * The lines of one video that match the filters: in a segment of a chosen
 * category (if any are chosen), said by a chosen person (if any), and in a
 * segment with a chosen participant (if any). No such filter → none.
 */
export function matchingLines(
  lines: SavedLine[],
  segments: { category: string; lineIds: string[]; participants?: SpeakerRef[]; mainSpeakers?: SpeakerRef[] }[],
  categories: ReadonlySet<string>,
  speakers: ReadonlySet<string>,
  participants: ReadonlySet<string> = new Set(),
  mainSpeakers: ReadonlySet<string> = new Set(),
): LineMatch[] {
  if (!categories.size && !speakers.size && !participants.size && !mainSpeakers.size) return [];
  const segOf = new Map<string, (typeof segments)[number]>();
  for (const sg of segments) for (const id of sg.lineIds) segOf.set(id, sg);
  return [...lines]
    .sort((a, b) => a.startMs - b.startMs)
    .filter((l) => {
      const sg = segOf.get(l.id);
      if (categories.size && !(sg && categories.has(sg.category))) return false;
      if (speakers.size && !(l.speaker?.profileId && speakers.has(l.speaker.profileId))) return false;
      if (participants.size && !(sg && hasAny(sg.participants, participants))) return false;
      // Main speaker: says the line, or is marked main speaker of its category.
      const says = !!l.speaker?.profileId && mainSpeakers.has(l.speaker.profileId);
      if (mainSpeakers.size && !says && !(sg && hasAny(sg.mainSpeakers, mainSpeakers))) return false;
      return true;
    })
    .map((line) => ({ line, category: segOf.get(line.id)?.category ?? null }));
}

/** A marked category in a saved video (for the Categories tab). */
export interface CategoryEntry {
  video: SavedVideo;
  segment: Segment;
  /** Profiles saying lines in this category (for the main speaker filter). */
  saidBy?: string[];
}

/** The categories one participant took part in. `id` null = categories with no profile participant. */
export interface ParticipantGroup {
  id: string | null;
  name: string;
  entries: CategoryEntry[];
  /** How many of their categories are of each kind, in the CATEGORIES order. */
  byCategory: { id: string; count: number }[];
  videoCount: number;
}

/**
 * Categories grouped by participant (a category with several participants is
 * under each of them). Only chosen categories / participants when any are
 * chosen. People by name; categories with no profile participant last.
 */
export function groupByParticipant(
  entries: CategoryEntry[],
  categories: ReadonlySet<string> = new Set(),
  participants: ReadonlySet<string> = new Set(),
  mainSpeakers: ReadonlySet<string> = new Set(),
): ParticipantGroup[] {
  const groups = new Map<string, { id: string | null; name: string; entries: CategoryEntry[] }>();
  const add = (id: string | null, name: string, e: CategoryEntry) => {
    const key = id ?? '';
    const g = groups.get(key) ?? { id, name, entries: [] };
    g.entries.push(e);
    groups.set(key, g);
  };
  for (const e of entries) {
    if (categories.size && !categories.has(e.segment.category)) continue;
    if (mainSpeakers.size && !hasAny(e.segment.mainSpeakers, mainSpeakers) && !(e.saidBy ?? []).some((id) => mainSpeakers.has(id)))
      continue;
    const people = new Map<string, string>();
    for (const p of e.segment.participants ?? []) if (p.profileId) people.set(p.profileId, p.name);
    if (!people.size) {
      if (!participants.size) add(null, 'No participant with a profile', e);
      continue;
    }
    for (const [id, name] of people) if (!participants.size || participants.has(id)) add(id, name, e);
  }
  return [...groups.values()]
    .sort((a, b) => (a.id === null ? 1 : b.id === null ? -1 : a.name.localeCompare(b.name)))
    .map((g) => {
      const list = [...g.entries].sort(
        (a, b) => b.video.createdAtMs - a.video.createdAtMs || a.segment.startMs - b.segment.startMs,
      );
      const counts = new Map<string, number>();
      for (const e of list) counts.set(e.segment.category, (counts.get(e.segment.category) ?? 0) + 1);
      return {
        ...g,
        entries: list,
        byCategory: CATEGORIES.filter((c) => counts.has(c.id)).map((c) => ({ id: c.id as string, count: counts.get(c.id)! })),
        videoCount: new Set(list.map((e) => e.video.id)).size,
      };
    });
}
