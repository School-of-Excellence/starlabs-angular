/**
 * Scope Enhancement ↔ required-author ATC map — PURE logic (no Angular, no Firestore).
 *
 * The episodes are PRECOMPUTED offline (past data, end date fixed): the reference project's
 * map-scope-enhancement-to-required-atc/scripts/export_episodes.js runs the matching rules
 * (forms → required-author ATCs → 60-day episodes → form-group 0–60 d before → class) and writes
 * data/episodes_export.json. The screen imports that file ONCE into a single collection,
 * firestore-atc/atc_se_transcript/{anchorAtcId}, and from then on only reads it. The pasted
 * transcript is written into the SAME doc.
 *
 * Two exports are imported into the same collection (§12): the core set (uP!/LYL, required
 * authors) and the LFL set (any author). Each doc carries the export's rules in `source`.
 *
 * Plan: specs/plans/2026-11-26-scope-enhancement-atc-transcript-map.md (§11, §12 revisions 2026-11-30)
 */

// ── constants ─────────────────────────────────────────────────────────────────────────────

export const COLLECTION = 'atc_se_transcript';
/** Same floor as extract_transcripts.js — shorter is not a real session transcript. */
export const MIN_TRANSCRIPT_CHARS = 200;
/** Firestore batch cap. */
export const BATCH_LIMIT = 500;

export type EpisodeClass = 'first_cycle' | 'second_cycle' | 'standalone_preatc';
export const CLASSES: EpisodeClass[] = ['first_cycle', 'second_cycle', 'standalone_preatc'];
export const CLASS_LABEL: Record<EpisodeClass, string> = {
  first_cycle: 'First cycle',
  second_cycle: 'Second cycle',
  standalone_preatc: 'Standalone Pre-ATC',
};

export const FORM_SHORT_NAME: Record<string, string> = {
  pSvB62jcyrgSSUI1WqtC: 'Pre-ATC',
  PXG71F09gzNoDCraQFBG: 'Aspiration',
  jaGY5kDrrhECQsny95Ns: 'uP! Life',
  QundpMXgXlXiCJYZ7WU4: 'B!G',
};

// ── names ─────────────────────────────────────────────────────────────────────────────────

/** "harini ramachandran" → "Harini Ramachandran" (author names are stored lowercase). */
export function titleCase(s: string): string {
  return (s ?? '').replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1));
}

// ── dates ─────────────────────────────────────────────────────────────────────────────────

/** Firestore Timestamp | Date | ISO string | ms → ms, or null. */
export function toMs(v: any): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v?.toMillis === 'function') return v.toMillis();
  if (typeof v?.toDate === 'function') return v.toDate().getTime();
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === 'number') return isFinite(v) ? v : null;
  if (typeof v === 'string') { const t = Date.parse(v); return isNaN(t) ? null : t; }
  return null;
}

/** India Standard Time offset (UTC+5:30, no DST) — every participant/specialist works in IST. */
export const IST_OFFSET_MS = 330 * 60_000;

/** 'YYYY-MM-DD' as the IST calendar day (fixed offset, so the result is the same in any browser TZ). */
export function isoDay(t: number | null | undefined): string {
  return t === null || t === undefined ? '' : new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

// ── import: episodes_export.json → Firestore docs ─────────────────────────────────────────

export interface ExportFormGroup {
  queueId: string; queueName: string; date: string; gapDays: number;
  formIds: string[]; formNames: string[]; formDocIds: string[];
}
export interface ExportEpisode {
  anchorAtcId: string; atcIds: string[]; profileid: string; participantName: string;
  class: EpisodeClass | null; skipReason?: string | null; product: string;
  rxStart: string; rxEnd: string; authorIds: string[]; authorNames: string[];
  formGroup: ExportFormGroup | null;
}
export interface ExportMeta {
  kind: string; version: number; builtAt: string; rxBefore: string;
  products: string[]; anyAuthor: boolean; groupDate: string;
  episodeGapDays: number; matchWindowDays: number; counts: Record<string, unknown>;
}
export interface ExportFile {
  meta: ExportMeta;
  episodes: ExportEpisode[];
  skipped?: ExportEpisode[];
}

// ── source: which export a doc came from ─────────────────────────────────────────────────

export type EpisodeSet = 'core' | 'lfl';
export const SETS: EpisodeSet[] = ['core', 'lfl'];
/** Internal grouping only — the UI always names the products, never "core". */
export const SET_LABEL: Record<EpisodeSet, string> = { core: 'uP! / LYL', lfl: 'LFL' };

/** The export's rules, stored on every episode doc as `source` (lowercase Firestore keys). */
export interface EpisodeSource {
  set: EpisodeSet;
  products: string[];
  anyauthor: boolean;
  groupdate: string;
  rxbefore: string;
  gapdays: number;
  windowdays: number;
  builtat: string;
}

export const GROUP_DATE_LABEL: Record<string, string> = {
  earliest: 'form-group dated by its earliest form',
  latest: 'form-group dated by its latest form',
  latest_before_rx: 'form-group dated by its latest form on/before the first prescription',
};

/** LFL is its own set (any author); everything else is the core required-author set. */
export function sourceFromMeta(m: ExportMeta): EpisodeSource {
  return {
    set: m.products.includes('LFL') ? 'lfl' : 'core',
    products: [...m.products],
    anyauthor: m.anyAuthor === true,
    groupdate: m.groupDate,
    rxbefore: m.rxBefore,
    gapdays: m.episodeGapDays,
    windowdays: m.matchWindowDays,
    builtat: m.builtAt,
  };
}

/** Stored map → EpisodeSource, or null if the doc predates §12 / is malformed. */
export function readSource(raw: any): EpisodeSource | null {
  if (!raw || !SETS.includes(raw.set) || !Array.isArray(raw.products)) return null;
  return {
    set: raw.set, products: raw.products.map(String), anyauthor: raw.anyauthor === true,
    groupdate: String(raw.groupdate ?? ''), rxbefore: String(raw.rxbefore ?? ''),
    gapdays: Number(raw.gapdays ?? 0), windowdays: Number(raw.windowdays ?? 0), builtat: String(raw.builtat ?? ''),
  };
}

/** The last day included: rxBefore is exclusive ('2026-02-01' → '2026-01-31'). */
export function lastRxDay(rxBefore: string): string {
  const t = Date.parse(rxBefore);
  return isNaN(t) ? rxBefore : new Date(t - 86_400_000).toISOString().slice(0, 10);
}

export interface ParsedImport {
  ok: boolean;
  error: string | null;
  meta: ExportMeta | null;
  source: EpisodeSource | null;
  episodes: ExportEpisode[];
  counts: Record<EpisodeClass, number>;
  invalid: number;
}

const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0;

/** Validate one exported episode — only classified, well-formed ones are imported. */
export function isValidEpisode(e: any): e is ExportEpisode {
  return !!e && isStr(e.anchorAtcId) && Array.isArray(e.atcIds) && e.atcIds.every(isStr)
    && e.atcIds.includes(e.anchorAtcId) && isStr(e.profileid)
    && CLASSES.includes(e.class) && toMs(e.rxStart) !== null && toMs(e.rxEnd) !== null
    && Array.isArray(e.authorIds) && Array.isArray(e.authorNames);
}

/** meta must name its products and group-date rule — older exports did not, so their set is unknown. */
export function isValidMeta(m: any): m is ExportMeta {
  return !!m && m.kind === 'scope-enhancement-episodes' && Array.isArray(m.products) && m.products.length > 0
    && m.products.every(isStr) && isStr(m.groupDate) && isStr(m.rxBefore) && isStr(m.builtAt)
    && typeof m.episodeGapDays === 'number' && typeof m.matchWindowDays === 'number';
}

/**
 * Parse the export file text. `episodes` is imported with `meta` copied onto each doc as
 * `source`; `skipped` stays local. Duplicate anchors keep the first.
 */
export function parseExport(text: string): ParsedImport {
  const empty: ParsedImport = { ok: false, error: null, meta: null, source: null, episodes: [], counts: { first_cycle: 0, second_cycle: 0, standalone_preatc: 0 }, invalid: 0 };
  let raw: any;
  try { raw = JSON.parse(text); } catch { return { ...empty, error: 'Not valid JSON' }; }
  if (raw?.meta?.kind !== 'scope-enhancement-episodes' || !Array.isArray(raw?.episodes)) {
    return { ...empty, error: 'Not an episodes_export.json file (expected meta.kind = "scope-enhancement-episodes")' };
  }
  if (!isValidMeta(raw.meta)) {
    return { ...empty, error: 'Export meta has no products / groupDate — re-run scripts/export_episodes.js' };
  }
  const source = sourceFromMeta(raw.meta);
  const seen = new Set<string>();
  const episodes: ExportEpisode[] = [];
  let invalid = 0;
  for (const e of raw.episodes) {
    if (!isValidEpisode(e)) { invalid++; continue; }
    if (seen.has(e.anchorAtcId)) continue;
    seen.add(e.anchorAtcId);
    episodes.push(e);
  }
  const counts = { first_cycle: 0, second_cycle: 0, standalone_preatc: 0 } as Record<EpisodeClass, number>;
  episodes.forEach((e) => counts[e.class as EpisodeClass]++);
  if (!episodes.length) return { ...empty, meta: raw.meta, source, invalid, error: 'No valid episodes in the file' };
  return { ok: true, error: null, meta: raw.meta, source, episodes, counts, invalid };
}

/**
 * Exported episode → the METADATA fields of its Firestore doc. Never contains transcript
 * fields, so a re-import (setDoc merge) can never overwrite a saved transcript. Dates are
 * passed through `toDate` so the caller supplies real Date objects (stored as Timestamps).
 */
export function episodeMetadata(e: ExportEpisode, source: EpisodeSource, now: unknown): Record<string, unknown> {
  const fg = e.formGroup;
  return {
    anchoratcid: e.anchorAtcId,
    atcids: e.atcIds,
    profileid: e.profileid,
    participantname: e.participantName ?? '',
    class: e.class,
    product: e.product ?? null,
    rxstart: new Date(e.rxStart),
    rxend: new Date(e.rxEnd),
    authorids: e.authorIds,
    authornames: e.authorNames,
    formgroup: fg ? {
      queueid: fg.queueId, queuename: fg.queueName ?? '', date: new Date(fg.date), gapdays: fg.gapDays,
      formids: fg.formIds ?? [], formnames: fg.formNames ?? [], formdocids: fg.formDocIds ?? [],
    } : null,
    source: { ...source },
    importedat: now,
  };
}

// ── Firestore doc → table row ─────────────────────────────────────────────────────────────

export interface EpisodeRow {
  key: string;                 // doc id = anchor ATC id
  set: EpisodeSet;
  source: EpisodeSource | null;
  atcIds: string[];
  profileid: string;
  participantName: string;
  cls: EpisodeClass;
  product: string;
  rxStart: number;
  rxEnd: number;
  specialistIds: string[];
  specialistNames: string[];
  queueId: string;
  queueName: string;
  formDate: number | null;
  formGapDays: number | null;
  formIds: string[];
  formNames: string[];
  formDocIds: string[];
  formSummary: string;
  hasTranscript: boolean;
  chars: number;
  hasVideo: boolean;
  videoUrl: string | null;
  videoFileName: string | null;
  /** Who set the saved link: 'auto' (queue → mapped event match) or 'manual' (operator). null = never set. */
  videoSource: VideoSource | null;
  /** The `participant videos` doc the FIRST saved link came from (null for a pasted link). */
  videoPvid: string | null;
  /** Every saved link; video_url mirrors the first. */
  videoLinks: SavedVideoLink[];
  /** The match a manual choice was taken against (null = unknown / legacy). */
  videoMatchKey: string | null;
  /** false when the saved link is not a downloadable Dropbox video file link. */
  videoLinkOk: boolean;
  updatedAt: number | null;
  /** Videos on an event mapped to this row's queue; null until videos + mapping are loaded. */
  seVideoMatches: number | null;
  /** Saved link vs the current match; null until videos + mapping are loaded. */
  videoStatus: VideoStatus | null;
}

export type VideoSource = 'auto' | 'manual';
/** ok = nothing to do · stale = an auto/empty row the next Apply would write · conflict = manual row whose match differs. */
export type VideoStatus = 'ok' | 'stale' | 'conflict';

export function formSummary(formIds: string[], formNames: string[]): string {
  const short = formIds.map((id) => FORM_SHORT_NAME[id]).filter(Boolean);
  return [...new Set(short.length ? short : formNames)].join(' + ');
}

/** Shown instead of a missing name — a document id is never displayed. */
export const UNKNOWN_SPECIALIST = 'Unknown specialist';
export const UNNAMED_PARTICIPANT = 'Unnamed participant';

/** A stored author name that is not a real name: empty, or the export's id fallback (name === id). */
export function isMissingName(id: string, name: unknown): boolean {
  const n = typeof name === 'string' ? name.trim() : '';
  return !n || n === id;
}

/**
 * Author ids whose stored name is missing (the LFL export stored the id as the name for authors
 * outside the required list). Only these are looked up in profile_data — nothing else is queried.
 */
export function unresolvedAuthorIds(docs: any[]): string[] {
  const out = new Set<string>();
  for (const d of docs) {
    const ids: string[] = Array.isArray(d?.authorids) ? d.authorids : [];
    const names: unknown[] = Array.isArray(d?.authornames) ? d.authornames : [];
    ids.forEach((id, i) => { if (typeof id === 'string' && id && isMissingName(id, names[i])) out.add(id); });
  }
  return [...out];
}

/**
 * Specialist names: the stored name, else the name looked up in profile_data (`resolved`),
 * else "Unknown specialist" — never the id.
 */
export function specialistNames(ids: string[], stored: unknown[], resolved?: Map<string, string>): string[] {
  return ids.map((id, i) => {
    if (!isMissingName(id, stored[i])) return titleCase(String(stored[i]).trim());
    const r = resolved?.get(id)?.trim();
    return r ? titleCase(r) : UNKNOWN_SPECIALIST;
  });
}

export function docToRow(id: string, d: any, resolved?: Map<string, string>): EpisodeRow | null {
  if (!d || !CLASSES.includes(d.class)) return null;
  const fg = d.formgroup ?? null;
  const text = typeof d.transcript_text === 'string' ? d.transcript_text : '';
  const ids: string[] = Array.isArray(d.authorids) ? d.authorids : [];
  const formIds: string[] = fg?.formids ?? [];
  const formNames: string[] = fg?.formnames ?? [];
  const source = readSource(d.source);
  return {
    key: id,
    set: source?.set ?? 'core',
    source,
    atcIds: Array.isArray(d.atcids) ? d.atcids : [id],
    profileid: String(d.profileid ?? ''),
    participantName: String(d.participantname ?? ''),
    cls: d.class,
    product: String(d.product ?? ''),
    rxStart: toMs(d.rxstart) ?? 0,
    rxEnd: toMs(d.rxend) ?? toMs(d.rxstart) ?? 0,
    specialistIds: ids,
    specialistNames: specialistNames(ids, Array.isArray(d.authornames) ? d.authornames : [], resolved),
    queueId: String(fg?.queueid ?? ''),
    queueName: String(fg?.queuename ?? ''),
    formDate: toMs(fg?.date),
    formGapDays: typeof fg?.gapdays === 'number' ? fg.gapdays : null,
    formIds, formNames,
    formDocIds: Array.isArray(fg?.formdocids) ? fg.formdocids : [],
    formSummary: formSummary(formIds, formNames),
    hasTranscript: text.trim().length > 0,
    chars: text.trim().length ? Number(d.chars ?? text.trim().length) : 0,
    hasVideo: typeof d.video_url === 'string' && d.video_url.length > 0,
    videoUrl: typeof d.video_url === 'string' && d.video_url ? d.video_url : null,
    videoFileName: typeof d.video_filename === 'string' && d.video_filename ? d.video_filename : null,
    videoSource: readVideoSource(d),
    videoPvid: typeof d.video_pvid === 'string' && d.video_pvid ? d.video_pvid : null,
    videoLinks: readVideoLinks(d),
    videoMatchKey: typeof d.video_matchkey === 'string' ? d.video_matchkey : null,
    videoLinkOk: d.video_linkok !== false,
    updatedAt: toMs(d.updatedat),
    seVideoMatches: null,
    videoStatus: null,
  };
}

// ── forms Q&A (view forms dialog) ─────────────────────────────────────────────────────────

/**
 * formarray → displayable Q&A, the reference fetchForms + renderForms rule: label / video /
 * audio fields and empty values dropped; date answers → YYYY-MM-DD; arrays / objects
 * flattened to "-key: value" lines.
 */
export function renderFormQA(formarray: any[] | undefined): Array<{ q: string; a: string }> {
  const out: Array<{ q: string; a: string }> = [];
  for (const f of formarray ?? []) {
    if (!f || ['label', 'video', 'audio'].includes(f.type)) continue;
    let v: any = f.value;
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (f.type === 'date') { const t = toMs(v); v = t === null ? String(v) : isoDay(t); }
    else if (Array.isArray(v)) {
      v = v.flatMap((el: any) => el && typeof el === 'object'
        ? Object.entries(el).map(([k, x]) => `-${k.trim()}: ${x}`)
        : el !== null && el !== undefined ? [`-${el}`] : []).join('\n');
    } else if (typeof v === 'object') {
      v = Object.entries(v).map(([k, x]) => `-${k.trim()}: ${x}`).join('\n');
    } else v = String(v);
    if (!v) continue;
    out.push({ q: String(f.fieldname ?? '').trim(), a: v });
  }
  return out;
}

// ── filters + tiles ───────────────────────────────────────────────────────────────────────

export interface RowFilter {
  product: string;             // '' = all
  search: string;
  specialist: string;          // author id or ''
  cls: string;                 // EpisodeClass or ''
  queue: string;               // queueId or ''
  transcript: '' | 'yes' | 'no';
  video: VideoFilter;
}
/** Saved link: auto · manual · missing · out of date (stale or conflict with the current match). */
export type VideoFilter = '' | 'auto' | 'manual' | 'missing' | 'multiple' | 'outofdate';
export const EMPTY_FILTER: RowFilter = { product: '', search: '', specialist: '', cls: '', queue: '', transcript: '', video: '' };

export function filterRows(rows: EpisodeRow[], f: RowFilter): EpisodeRow[] {
  const term = f.search.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.product && r.product !== f.product) return false;
    if (f.specialist && !r.specialistIds.includes(f.specialist)) return false;
    if (f.cls && r.cls !== f.cls) return false;
    if (f.queue && r.queueId !== f.queue) return false;
    if (f.transcript === 'yes' && !r.hasTranscript) return false;
    if (f.transcript === 'no' && r.hasTranscript) return false;
    if (f.video === 'auto' && !(r.hasVideo && r.videoSource === 'auto')) return false;
    if (f.video === 'manual' && !(r.hasVideo && r.videoSource === 'manual')) return false;
    if (f.video === 'missing' && r.hasVideo) return false;
    if (f.video === 'multiple' && r.videoLinks.length < 2) return false;
    if (f.video === 'outofdate' && !(r.videoStatus === 'stale' || r.videoStatus === 'conflict')) return false;
    if (term && !r.participantName.toLowerCase().includes(term)) return false;
    return true;
  });
}

export interface Tiles {
  episodes: number;
  first_cycle: number;
  second_cycle: number;
  standalone_preatc: number;
  withTranscript: number;
  withoutTranscript: number;
}

export function tileCounts(rows: EpisodeRow[]): Tiles {
  const c = (k: EpisodeClass) => rows.filter((r) => r.cls === k).length;
  const withT = rows.filter((r) => r.hasTranscript).length;
  return {
    episodes: rows.length,
    first_cycle: c('first_cycle'), second_cycle: c('second_cycle'), standalone_preatc: c('standalone_preatc'),
    withTranscript: withT, withoutTranscript: rows.length - withT,
  };
}

/** Products present in the rows, sorted (the Product filter). */
export function productOptions(rows: EpisodeRow[]): string[] {
  return [...new Set(rows.map((r) => r.product).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** Specialists present in the rows (both sets), id → stored name, sorted by name. */
export function specialistOptions(rows: EpisodeRow[]): Array<{ id: string; name: string }> {
  const m = new Map<string, string>();
  rows.forEach((r) => r.specialistIds.forEach((id, i) => { if (!m.has(id)) m.set(id, r.specialistNames[i] ?? id); }));
  return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

/** One rules-strip line per imported set: the newest build's rules + how many rows it holds. */
export interface SourceSummary { set: EpisodeSet; source: EpisodeSource; count: number; mixedBuilds: boolean; }

export function sourceSummaries(rows: EpisodeRow[]): SourceSummary[] {
  const out = new Map<EpisodeSet, SourceSummary>();
  for (const r of rows) {
    if (!r.source) continue;
    const cur = out.get(r.set);
    if (!cur) { out.set(r.set, { set: r.set, source: r.source, count: 1, mixedBuilds: false }); continue; }
    cur.count++;
    if (r.source.builtat !== cur.source.builtat) {
      cur.mixedBuilds = true;
      if (r.source.builtat > cur.source.builtat) cur.source = r.source;
    }
  }
  return SETS.filter((s) => out.has(s)).map((s) => out.get(s)!);
}

/** Rows with no `source` (imported before §12) — they need a re-import. */
export function untaggedCount(rows: EpisodeRow[]): number {
  return rows.filter((r) => !r.source).length;
}

// ── video link (Dropbox) ──────────────────────────────────────────────────────────────────

/** File types accepted as the Scope Enhancement recording. */
export const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', 'wmv', 'mpg', 'mpeg', '3gp'];

export interface VideoLinkCheck {
  ok: boolean;
  /** Direct-download URL (dl.dropboxusercontent.com …dl=1) — what a downloader/worker fetches. */
  directUrl: string | null;
  /** The share link as pasted (trimmed). */
  sharedUrl: string | null;
  fileName: string | null;
  error: string | null;
}

/**
 * Is this pasted link a downloadable Dropbox VIDEO FILE? Same rule as
 * /evolution-prep-participants-v2 normalizeDropboxUrl / isDropboxFolderLink:
 *  - https, host dropbox.com / www.dropbox.com / dl.dropboxusercontent.com
 *  - a FILE link (/scl/fi/<id>/<name> or legacy /s/<id>/<name>) — folder links (/scl/fo/, /sh/) are
 *    not downloadable as one file (a worker 404s on them)
 *  - /scl/fi/ links need their rlkey (Dropbox refuses the link without it)
 *  - the file name ends in a video extension
 * The direct URL swaps the host to dl.dropboxusercontent.com and forces dl=1, keeping rlkey/st.
 * Format check only — it does not prove the file still exists or is shared.
 */
export function checkVideoLink(raw: string): VideoLinkCheck {
  const fail = (error: string): VideoLinkCheck => ({ ok: false, directUrl: null, sharedUrl: null, fileName: null, error });
  const t = (raw ?? '').trim();
  if (!t) return fail('Paste the video link');
  if (/\s/.test(t)) return fail('The link contains spaces — paste a single link');
  let u: URL;
  try { u = new URL(t); } catch { return fail('Not a valid link (expected https://www.dropbox.com/…)'); }
  if (u.protocol !== 'https:') return fail('Link must start with https://');
  const host = u.hostname.toLowerCase();
  if (!['dropbox.com', 'www.dropbox.com', 'dl.dropboxusercontent.com'].includes(host)) {
    return fail(`Not a Dropbox link (${host}) — copy the link from Dropbox`);
  }
  const path = u.pathname;
  if (/^\/(scl\/fo|sh)\//i.test(path)) return fail('This is a FOLDER link — open the video file in Dropbox and copy its own link');
  const m = path.match(/^\/(scl\/fi|s)\/[^/]+\/([^/]+)$/i);
  if (!m) return fail('Not a Dropbox file share link (expected …/scl/fi/<id>/<file name>)');
  if (m[1].toLowerCase() === 'scl/fi' && !u.searchParams.get('rlkey')) {
    return fail('Link is missing its rlkey — use "Copy link" in Dropbox and paste the whole link');
  }
  let fileName = m[2];
  try { fileName = decodeURIComponent(fileName); } catch { /* keep as is */ }
  const ext = (fileName.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
  if (!VIDEO_EXTENSIONS.includes(ext)) {
    return fail(`"${fileName}" is not a video file (allowed: ${VIDEO_EXTENSIONS.join(', ')})`);
  }
  const d = new URL(u.toString());
  d.hostname = 'dl.dropboxusercontent.com';
  d.searchParams.delete('raw');
  d.searchParams.set('dl', '1');
  return { ok: true, directUrl: d.toString(), sharedUrl: t, fileName, error: null };
}

/** Every field a transcript save writes — removed together by "Remove". */
export const TRANSCRIPT_FIELDS = [
  'transcript_text', 'chars', 'transcriptsource', 'savedby', 'savedat',
  'video_url', 'video_url_shared', 'video_filename',
  'video_source', 'video_pvid', 'video_eventid', 'video_linkok', 'video_setat', 'video_setby',
  'video_links', 'video_matchkey',
] as const;

/**
 * Fields that clear a wrongly saved transcript (and its video link) from the episode doc. `del` is
 * Firestore's deleteField() sentinel (passed in to keep this module SDK-free). Episode metadata is
 * untouched; who removed it and when is kept.
 */
export function transcriptRemovalFields(actor: Actor, now: unknown, del: unknown): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  TRANSCRIPT_FIELDS.forEach((k) => { p[k] = del; });
  p['removedby'] = actor;
  p['removedat'] = now;
  p['updatedby'] = actor;
  p['updatedat'] = now;
  return p;
}

// ── errors: never surface a document id / path ───────────────────────────────────────────

/**
 * Error text safe to show in the UI or console: Firestore resource paths and id-like tokens
 * (auto ids are 20 chars) are redacted. Use for every console.error / snackbar / inline error.
 */
export function safeErrorMessage(e: unknown): string {
  const anyE = e as any;
  const code = typeof anyE?.code === 'string' ? anyE.code : '';
  const msg = typeof anyE?.message === 'string' ? anyE.message : String(e ?? 'Unknown error');
  const clean = msg
    .replace(/projects\/[^\s'"]+/g, '[path]')
    .replace(/documents\/[^\s'"]+/g, '[path]')
    .replace(/\b[A-Za-z0-9_-]{20,}\b/g, '[id]');
  return code && !clean.includes(code) ? `${code}: ${clean}` : clean;
}

// ── transcript ────────────────────────────────────────────────────────────────────────────

export function validateTranscript(text: string): { ok: boolean; chars: number; error: string | null } {
  const t = (text ?? '').trim();
  if (!t) return { ok: false, chars: 0, error: 'Paste the transcript first' };
  if (t.length < MIN_TRANSCRIPT_CHARS) return { ok: false, chars: t.length, error: 'Too short' };
  return { ok: true, chars: t.length, error: null };
}

/**
 * What the dialog may save: a transcript, a Dropbox video link, or both — each optional, but at least one,
 * and whatever is filled in must be valid (transcript ≥ MIN_TRANSCRIPT_CHARS, link passes checkVideoLink).
 */
export function checkEntry(text: string, video: string): { ok: boolean; error: string | null } {
  const hasText = !!(text ?? '').trim();
  const hasVideo = !!(video ?? '').trim();
  if (!hasText && !hasVideo) return { ok: false, error: 'Paste a transcript or a video link' };
  if (hasText) { const t = validateTranscript(text); if (!t.ok) return { ok: false, error: t.error }; }
  if (hasVideo) { const v = checkVideoLink(video); if (!v.ok) return { ok: false, error: v.error }; }
  return { ok: true, error: null };
}

export interface Actor { uid: string | null; pid: string | null; name: string | null; }

/**
 * Transcript (+ optional video link) fields merged into the episode doc. `savedat`/`savedby` only on the FIRST save,
 * so a replace keeps who created it. Timestamps are passed in (serverTimestamp at the call site).
 */
export function transcriptFields(text: string, actor: Actor, now: unknown, isFirst: boolean,
                                 video: VideoLinkCheck | null = null, del: unknown = null,
                                 writeVideo = true, matchkey = ''): Record<string, unknown> {
  const t = (text ?? '').trim();
  const v = video?.ok ? video : null;
  // No transcript (a video-link-only save): the transcript fields are removed (`del` = deleteField()).
  const p: Record<string, unknown> = t
    ? { transcript_text: t, chars: t.length, transcriptsource: 'paste' }
    : { transcript_text: del, chars: del, transcriptsource: del };
  p['updatedby'] = actor;
  p['updatedat'] = now;
  // writeVideo=false: the link was not touched in the dialog, so the saved (maybe auto) link stays as it is.
  // Otherwise always written (null = no link) so clearing the input removes a saved link — a MANUAL change.
  if (writeVideo) {
    // a pasted link replaces every saved link (one manual link, or none)
    Object.assign(p, videoLinksFields(v ? [pastedLink(v)] : [], 'manual', matchkey, actor, now));
  }
  if (isFirst) { p['savedby'] = actor; p['savedat'] = now; }
  return p;
}

// ── participant videos (default DB, written by /participant_videos_mapping) — read-only ─────

/** The mapping screen's collection: one doc per video, `delete: true` = soft-deleted. */
export const PARTICIPANT_VIDEOS = 'participant videos';


export interface ParticipantVideo {
  id: string;
  profileid: string;
  title: string;
  type: string;
  recordedDate: number | null;
  eventId: string | null;
  url: string;
}

/** A `participant videos` doc → entry; null for deleted docs or docs without a profileid. */
export function toParticipantVideo(id: string, d: any): ParticipantVideo | null {
  if (!d || d.delete === true) return null;
  const pid = typeof d.profileid === 'string' ? d.profileid.trim() : '';
  if (!pid) return null;
  const ref = d.eventref;
  const eventId = ref && typeof ref.id === 'string' && ref.id ? ref.id : null;
  const str = (v: any) => (typeof v === 'string' ? v.trim() : '');
  return { id, profileid: pid, title: str(d.title), type: str(d.type), recordedDate: toMs(d.recordeddate), eventId, url: str(d.videourl) };
}

/** profileid → that participant's videos, newest recorded first (undated last). */
export function groupVideosByProfile(videos: ParticipantVideo[]): Map<string, ParticipantVideo[]> {
  const m = new Map<string, ParticipantVideo[]>();
  videos.forEach((v) => m.set(v.profileid, [...(m.get(v.profileid) ?? []), v]));
  m.forEach((list) => list.sort((a, b) => (b.recordedDate ?? -Infinity) - (a.recordedDate ?? -Infinity)));
  return m;
}


/** Unique non-empty event ids across the videos (for one name lookup). */
export function videoEventIds(videos: ParticipantVideo[]): string[] {
  return [...new Set(videos.map((v) => v.eventId).filter((x): x is string => !!x))];
}

// ── queue ↔ event map (classify/sequeueeventmap, default DB) ─────────────────────────────

/** Operator-maintained many-to-many map: which `event collection` events are a queue's SE events. */
export const SE_EVENT_MAP_DOC = { collection: 'classify', id: 'sequeueeventmap' } as const;
/** An event may fall up to this many days after its queue ends (operator, 2026-12-04). */
export const EVENT_MARGIN_DAYS = 60;
const DAY_MS = 86_400_000;

export type QueueEventMap = Record<string, string[]>;

export interface QueueWindow {
  id: string;
  name: string;
  start: number | null;
  end: number | null;
  liveEventId: string | null;   // queue generation.liveeventid (set by queue creation)
}

export interface SeEvent {
  id: string;
  name: string;
  start: number | null;
  mappedQueueIds: string[];     // event collection.mappedqueue[] ids (set by queue creation)
}

/** Event start inside [queue start, queue end + margin], compared as IST days. */
export function eventFitsQueue(ev: SeEvent, q: QueueWindow, marginDays = EVENT_MARGIN_DAYS): boolean {
  if (ev.start === null || q.start === null || q.end === null) return false;
  const d = isoDay(ev.start);
  return d >= isoDay(q.start) && d <= isoDay(q.end + marginDays * DAY_MS);
}

/** Inside the margin but after the queue's own end date (shown as ⚑). */
export function eventAfterQueueEnd(ev: SeEvent, q: QueueWindow): boolean {
  return ev.start !== null && q.end !== null && isoDay(ev.start) > isoDay(q.end);
}

/** Events that fit at least one queue, plus every event already ticked; newest first. */
export function eventsInRange(events: SeEvent[], queues: QueueWindow[], map: QueueEventMap, marginDays = EVENT_MARGIN_DAYS): SeEvent[] {
  const ticked = new Set(Object.values(map).flat());
  return events
    .filter((e) => ticked.has(e.id) || queues.some((q) => eventFitsQueue(e, q, marginDays)))
    .sort((a, b) => (b.start ?? -Infinity) - (a.start ?? -Infinity));
}

/** Stored doc → map; drops non-string ids and duplicates. null when the doc has no usable map. */
export function readQueueEventMap(d: any): QueueEventMap | null {
  const raw = d?.queues;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: QueueEventMap = {};
  Object.entries(raw).forEach(([qid, ids]) => {
    if (!qid || !Array.isArray(ids)) return;
    out[qid] = [...new Set(ids.filter((x): x is string => typeof x === 'string' && x.length > 0))];
  });
  return out;
}

/** Before anything is saved: the links queue creation already made (liveeventid, mappedqueue[]). */
export function prefillQueueEventMap(queues: QueueWindow[], events: SeEvent[]): QueueEventMap {
  const out: QueueEventMap = {};
  queues.forEach((q) => {
    const ids = new Set<string>();
    if (q.liveEventId) ids.add(q.liveEventId);
    events.forEach((e) => e.mappedQueueIds.includes(q.id) && ids.add(e.id));
    out[q.id] = [...ids];
  });
  return out;
}

/** "queueId|eventId" keys of the links queue creation made — marked in the dialog. */
export function existingLinkKeys(queues: QueueWindow[], events: SeEvent[]): Set<string> {
  const keys = new Set<string>();
  Object.entries(prefillQueueEventMap(queues, events)).forEach(([qid, ids]) => ids.forEach((e) => keys.add(`${qid}|${e}`)));
  return keys;
}

export interface SeVideoMatch {
  /** Every distinct file on the queue's mapped events (same Dropbox file twice → once), saved in this order. */
  all: ParticipantVideo[];
  best: ParticipantVideo | null;
  count: number;
  /** Videos on a mapped event whose `videourl` is empty — nothing to save; fix on /participant_videos_mapping. */
  noLink: number;
}

/** A link without its query string — two share links to the same Dropbox file compare equal. */
export function fileKey(url: string): string { return (url ?? '').trim().split('?')[0].toLowerCase(); }

/**
 * The participant's videos on one of the queue's mapped events. No prescription-date check (operator,
 * 2026-12-04). Order: most recently recorded first, undated last, ties → doc id (stable). Duplicates of
 * the same file keep the first. Videos without a link are reported (noLink), not matched.
 */
export function matchSeVideos(videos: ParticipantVideo[], eventIds: string[] | undefined): SeVideoMatch {
  const set = new Set(eventIds ?? []);
  const onEvent = videos.filter((v) => v.eventId && set.has(v.eventId));
  const linked = onEvent.filter((v) => !!v.url)
    .sort((a, b) => (b.recordedDate ?? -Infinity) - (a.recordedDate ?? -Infinity) || a.id.localeCompare(b.id));
  const seen = new Set<string>();
  const all = linked.filter((v) => { const k = fileKey(v.url); if (seen.has(k)) return false; seen.add(k); return true; });
  return { all, best: all[0] ?? null, count: all.length, noLink: onEvent.length - linked.length };
}

// ── saved SE video links (on the episode doc) ────────────────────────────────────────────

/** One saved link. `pvid` null = pasted by hand. */
export interface SavedVideoLink {
  pvid: string | null;
  url: string;          // direct download for a Dropbox file, else the link as is
  shared: string;       // as pasted / as on /participant_videos_mapping
  filename: string | null;
  eventid: string | null;
  linkok: boolean;      // a downloadable Dropbox video file link
}

/** A link saved before video_source existed was pasted by hand → manual. */
export function readVideoSource(d: any): VideoSource | null {
  if (d?.video_source === 'auto' || d?.video_source === 'manual') return d.video_source;
  return typeof d?.video_url === 'string' && d.video_url ? 'manual' : null;
}

/** `video_links` when present; otherwise the single legacy link fields (or none). */
export function readVideoLinks(d: any): SavedVideoLink[] {
  const str = (v: any) => (typeof v === 'string' && v ? v : null);
  if (Array.isArray(d?.video_links)) {
    return d.video_links
      .filter((l: any) => l && str(l.url))
      .map((l: any) => ({ pvid: str(l.pvid), url: l.url, shared: str(l.shared) ?? l.url, filename: str(l.filename),
        eventid: str(l.eventid), linkok: l.linkok !== false }));
  }
  const url = str(d?.video_url);
  return url ? [{ pvid: str(d?.video_pvid), url, shared: str(d?.video_url_shared) ?? url, filename: str(d?.video_filename),
    eventid: str(d?.video_eventid), linkok: d?.video_linkok !== false }] : [];
}

/** A participant video → saved link: a Dropbox video file like a paste (direct URL); anything else as is, flagged. */
export function toSavedLink(v: ParticipantVideo): SavedVideoLink {
  const c = checkVideoLink(v.url);
  return { pvid: v.id, url: c.ok ? c.directUrl! : v.url, shared: v.url, filename: c.ok ? c.fileName : (v.title || null),
    eventid: v.eventId, linkok: c.ok };
}

/** A checked pasted link → saved link. */
export function pastedLink(c: VideoLinkCheck): SavedVideoLink {
  return { pvid: null, url: c.directUrl!, shared: c.sharedUrl!, filename: c.fileName, eventid: null, linkok: true };
}

/** The match a decision was taken against — sorted participant-video ids. */
export function matchKey(videos: ParticipantVideo[]): string { return videos.map((v) => v.id).sort().join(','); }

/**
 * Episode-doc fields that save `links` as the SE video links. `video_url`/`_shared`/`_filename` mirror the
 * FIRST link (operator choice (a), 2026-12-04), so a reader of one link keeps working; removing the first
 * moves the next one up. `matchkey` records the match the decision was taken against, so a manual choice
 * only comes back for approval when the mapping's match actually changes. `source: null` clears everything.
 */
export function videoLinksFields(links: SavedVideoLink[], source: VideoSource | null, matchkey: string,
                                 actor: Actor, now: unknown): Record<string, unknown> {
  const f = links[0] ?? null;
  return {
    video_links: links.map((l) => ({ ...l })),
    video_url: f?.url ?? null,
    video_url_shared: f?.shared ?? null,
    video_filename: f?.filename ?? null,
    video_linkok: f ? f.linkok : null,
    video_pvid: f?.pvid ?? null,
    video_eventid: f?.eventid ?? null,
    video_source: source,
    video_matchkey: matchkey,
    video_setat: now,
    video_setby: actor,
    updatedat: now,
    updatedby: actor,
  };
}

/** Saved links vs the current match. */
export function videoStatus(r: Pick<EpisodeRow, 'videoSource' | 'videoLinks' | 'videoMatchKey'>, matches: ParticipantVideo[]): VideoStatus {
  const key = matchKey(matches);
  const savedKey = r.videoLinks.map((l) => l.pvid ?? '').sort().join(',');
  if (r.videoSource === 'manual') {
    if (!matches.length) return 'ok';                                    // nothing to offer instead
    if (r.videoMatchKey !== null) return r.videoMatchKey === key ? 'ok' : 'conflict';   // decided against this match?
    return savedKey === key ? 'ok' : 'conflict';                         // legacy paste: differs from the match
  }
  if (r.videoSource === 'auto') return savedKey === key ? 'ok' : 'stale';
  return matches.length ? 'stale' : 'ok';
}

export interface VideoSyncItem { key: string; videos: ParticipantVideo[]; }
export interface VideoSyncPlan {
  /** auto / empty rows: write the new match (videos [] = clear an auto link). */
  writes: VideoSyncItem[];
  /** manual rows whose match changed — overwritten only when the operator approves. */
  conflicts: VideoSyncItem[];
}

export function planVideoSync(rows: EpisodeRow[], matches: (r: EpisodeRow) => ParticipantVideo[]): VideoSyncPlan {
  const plan: VideoSyncPlan = { writes: [], conflicts: [] };
  rows.forEach((r) => {
    const m = matches(r);
    const s = videoStatus(r, m);
    if (s === 'stale') plan.writes.push({ key: r.key, videos: m });
    if (s === 'conflict') plan.conflicts.push({ key: r.key, videos: m });
  });
  return plan;
}
