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
 * Plan: specs/plans/2026-11-26-scope-enhancement-atc-transcript-map.md (§11 revision 2026-11-30)
 */

// ── constants ─────────────────────────────────────────────────────────────────────────────

export const COLLECTION = 'atc_se_transcript';
export const CLASSIFY_DOC = { collection: 'classify', id: 'requiredatcauthors' } as const;
/** Same floor as extract_transcripts.js — shorter is not a real session transcript. */
export const MIN_TRANSCRIPT_CHARS = 200;
/** Firestore batch cap. */
export const BATCH_LIMIT = 500;
/** The rules the export was built with (shown in the rules strip). */
export const BUILD_RULES = { endDate: '2026-01-31', episodeGapDays: 60, matchWindowDays: 60 } as const;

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

// ── author list (classify/requiredatcauthors) ─────────────────────────────────────────────

export interface RequiredAuthor { id: string; name: string; }
export interface AuthorList { authors: RequiredAuthor[]; ids: Set<string>; nameOf: Map<string, string>; }

/**
 * Accepts { authors: [{ id, name }] } (stored shape) or { "<name>": "<id>" } (the reference
 * requiredauthorlist.json). Blank ids dropped; duplicates keep the first name; sorted by name.
 */
export function parseAuthorList(raw: any): AuthorList {
  const out: RequiredAuthor[] = [];
  if (raw && Array.isArray(raw.authors)) {
    for (const a of raw.authors) {
      const id = typeof a?.id === 'string' ? a.id.trim() : '';
      if (id) out.push({ id, name: String(a?.name ?? id).trim() || id });
    }
  } else if (raw && typeof raw === 'object') {
    for (const [name, id] of Object.entries(raw)) {
      if (typeof id === 'string' && id.trim()) out.push({ id: id.trim(), name: name.trim() || id.trim() });
    }
  }
  const nameOf = new Map<string, string>();
  const authors: RequiredAuthor[] = [];
  for (const a of out) {
    if (nameOf.has(a.id)) continue;
    nameOf.set(a.id, a.name);
    authors.push(a);
  }
  authors.sort((a, b) => a.name.localeCompare(b.name));
  return { authors, ids: new Set(nameOf.keys()), nameOf };
}

/** "harini ramachandran" → "Harini Ramachandran" (the author list keys are lowercase). */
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

/** 'YYYY-MM-DD' (UTC, like the reference). */
export function isoDay(t: number | null | undefined): string {
  return t === null || t === undefined ? '' : new Date(t).toISOString().slice(0, 10);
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
export interface ExportFile {
  meta: { kind: string; version: number; builtAt: string; rxBefore: string; episodeGapDays: number; matchWindowDays: number; counts: Record<string, unknown> };
  episodes: ExportEpisode[];
  skipped?: ExportEpisode[];
}

export interface ParsedImport {
  ok: boolean;
  error: string | null;
  meta: ExportFile['meta'] | null;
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

/**
 * Parse the export file text. Only `episodes` is imported; `skipped` and `meta` stay local.
 * Duplicate anchors keep the first.
 */
export function parseExport(text: string): ParsedImport {
  const empty: ParsedImport = { ok: false, error: null, meta: null, episodes: [], counts: { first_cycle: 0, second_cycle: 0, standalone_preatc: 0 }, invalid: 0 };
  let raw: any;
  try { raw = JSON.parse(text); } catch { return { ...empty, error: 'Not valid JSON' }; }
  if (raw?.meta?.kind !== 'scope-enhancement-episodes' || !Array.isArray(raw?.episodes)) {
    return { ...empty, error: 'Not an episodes_export.json file (expected meta.kind = "scope-enhancement-episodes")' };
  }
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
  if (!episodes.length) return { ...empty, meta: raw.meta, invalid, error: 'No valid episodes in the file' };
  return { ok: true, error: null, meta: raw.meta, episodes, counts, invalid };
}

/**
 * Exported episode → the METADATA fields of its Firestore doc. Never contains transcript
 * fields, so a re-import (setDoc merge) can never overwrite a saved transcript. Dates are
 * passed through `toDate` so the caller supplies real Date objects (stored as Timestamps).
 */
export function episodeMetadata(e: ExportEpisode, now: unknown): Record<string, unknown> {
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
      queueid: fg.queueId, queuename: fg.queueName ?? fg.queueId, date: new Date(fg.date), gapdays: fg.gapDays,
      formids: fg.formIds ?? [], formnames: fg.formNames ?? [], formdocids: fg.formDocIds ?? [],
    } : null,
    importedat: now,
  };
}

// ── Firestore doc → table row ─────────────────────────────────────────────────────────────

export interface EpisodeRow {
  key: string;                 // doc id = anchor ATC id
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
  updatedAt: number | null;
}

export function formSummary(formIds: string[], formNames: string[]): string {
  const short = formIds.map((id) => FORM_SHORT_NAME[id]).filter(Boolean);
  return [...new Set(short.length ? short : formNames)].join(' + ');
}

/** Specialist names: prefer the live classify names, fall back to the names stored at import. */
export function specialistNames(ids: string[], stored: string[], authors: AuthorList | null): string[] {
  return ids.map((id, i) => titleCase(authors?.nameOf.get(id) ?? stored[i] ?? id));
}

export function docToRow(id: string, d: any, authors: AuthorList | null): EpisodeRow | null {
  if (!d || !CLASSES.includes(d.class)) return null;
  const fg = d.formgroup ?? null;
  const text = typeof d.transcript_text === 'string' ? d.transcript_text : '';
  const ids: string[] = Array.isArray(d.authorids) ? d.authorids : [];
  const formIds: string[] = fg?.formids ?? [];
  const formNames: string[] = fg?.formnames ?? [];
  return {
    key: id,
    atcIds: Array.isArray(d.atcids) ? d.atcids : [id],
    profileid: String(d.profileid ?? ''),
    participantName: String(d.participantname ?? ''),
    cls: d.class,
    product: String(d.product ?? ''),
    rxStart: toMs(d.rxstart) ?? 0,
    rxEnd: toMs(d.rxend) ?? toMs(d.rxstart) ?? 0,
    specialistIds: ids,
    specialistNames: specialistNames(ids, Array.isArray(d.authornames) ? d.authornames : [], authors),
    queueId: String(fg?.queueid ?? ''),
    queueName: String(fg?.queuename ?? fg?.queueid ?? ''),
    formDate: toMs(fg?.date),
    formGapDays: typeof fg?.gapdays === 'number' ? fg.gapdays : null,
    formIds, formNames,
    formDocIds: Array.isArray(fg?.formdocids) ? fg.formdocids : [],
    formSummary: formSummary(formIds, formNames),
    hasTranscript: text.trim().length > 0,
    chars: text.trim().length ? Number(d.chars ?? text.trim().length) : 0,
    updatedAt: toMs(d.updatedat),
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
  search: string;
  specialist: string;          // author id or ''
  cls: string;                 // EpisodeClass or ''
  queue: string;               // queueId or ''
  transcript: '' | 'yes' | 'no';
}
export const EMPTY_FILTER: RowFilter = { search: '', specialist: '', cls: '', queue: '', transcript: '' };

export function filterRows(rows: EpisodeRow[], f: RowFilter): EpisodeRow[] {
  const term = f.search.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.specialist && !r.specialistIds.includes(f.specialist)) return false;
    if (f.cls && r.cls !== f.cls) return false;
    if (f.queue && r.queueId !== f.queue) return false;
    if (f.transcript === 'yes' && !r.hasTranscript) return false;
    if (f.transcript === 'no' && r.hasTranscript) return false;
    if (term && !r.participantName.toLowerCase().includes(term) && !r.profileid.toLowerCase().includes(term)
        && !r.atcIds.some((id) => id.toLowerCase().includes(term))) return false;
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

// ── transcript ────────────────────────────────────────────────────────────────────────────

export function validateTranscript(text: string): { ok: boolean; chars: number; error: string | null } {
  const t = (text ?? '').trim();
  if (!t) return { ok: false, chars: 0, error: 'Paste the transcript first' };
  if (t.length < MIN_TRANSCRIPT_CHARS) return { ok: false, chars: t.length, error: 'Too short' };
  return { ok: true, chars: t.length, error: null };
}

export interface Actor { uid: string | null; pid: string | null; name: string | null; }

/**
 * Transcript fields merged into the episode doc. `savedat`/`savedby` only on the FIRST save,
 * so a replace keeps who created it. Timestamps are passed in (serverTimestamp at the call site).
 */
export function transcriptFields(text: string, actor: Actor, now: unknown, isFirst: boolean): Record<string, unknown> {
  const t = text.trim();
  const p: Record<string, unknown> = {
    transcript_text: t, chars: t.length, source: 'paste', updatedby: actor, updatedat: now,
  };
  if (isFirst) { p['savedby'] = actor; p['savedat'] = now; }
  return p;
}
