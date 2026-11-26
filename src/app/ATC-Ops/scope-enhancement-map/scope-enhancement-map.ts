/**
 * Scope Enhancement ↔ required-author ATC map — PURE logic.
 *
 * No Angular, no Firestore: every rule-shaped decision this screen makes lives here, so
 * the testing phase can cover it without a TestBed or a database.
 *
 * Port of ~/a_and_h_office_projects/map-scope-enhancement-to-required-atc/scripts/
 * build_matches.js steps 0–4. Differences from the reference are deliberate and listed:
 *   - the episode gap is a setting (default = the reference's 60 days);
 *   - the end date is a setting (default = the reference's RX_BEFORE, 2026-01-31 inclusive);
 *   - the Dropbox / Scope Enhancement −90/+30 window is gone — it only existed to search
 *     Dropbox; here the operator pastes the transcript;
 *   - episodes that the reference silently drops (no form-group / unclassified mix) are
 *     kept as SKIPPED with a reason, so the operator can see who was filtered out.
 *
 * Plan: specs/plans/2026-11-26-scope-enhancement-atc-transcript-map.md
 */

// ── constants (reference: atc-finetunning/scripts/lib/constants.js + build_matches.js) ─────────

export const DAY_MS = 86_400_000;

export const FORM_IDS = {
  GUIDED_PRE_ATC: 'pSvB62jcyrgSSUI1WqtC', // also reused by Guided Self-ATC — only the name differs
  ASPIRATION: 'PXG71F09gzNoDCraQFBG',     // uP! Life Aspiration Report
  UPLIFE: 'jaGY5kDrrhECQsny95Ns',         // uP! Life Report (old form)
  BIG: 'QundpMXgXlXiCJYZ7WU4',            // B!G / Legacy / uP! Life Report
} as const;
export const REQUIRED_FORM_LIST: string[] = Object.values(FORM_IDS);

export const FORM_SHORT_NAME: Record<string, string> = {
  [FORM_IDS.GUIDED_PRE_ATC]: 'Pre-ATC',
  [FORM_IDS.ASPIRATION]: 'Aspiration',
  [FORM_IDS.UPLIFE]: 'uP! Life',
  [FORM_IDS.BIG]: 'B!G',
};

export const ALLOWED_PRODUCT = ['uP!', 'LYL', 'B!G'];
/** `validated`, null or missing — the reference's ALLOWED_STATUS. */
export const isAllowedStatus = (s: unknown): boolean => s === 'validated' || s === null || s === undefined;

/** Form-group must be dated 0..60 days BEFORE the episode's first ATC. */
export const MATCH_WINDOW_DAYS = 60;
/** Consecutive ATCs ≤ this many days apart are one episode. Reference EPISODE_GAP_DAYS. */
export const DEFAULT_GAP_DAYS = 60;
export const GAP_DAY_OPTIONS = [30, 60, 90];
/** Reference RX_BEFORE = 2026-02-01 (exclusive) → end date 2026-01-31 inclusive. */
export const DEFAULT_END_DATE = '2026-01-31';
/** Same floor as extract_transcripts.js — shorter is not a real session transcript. */
export const MIN_TRANSCRIPT_CHARS = 200;
/** Firestore `in` / `array-contains-any` cap. */
export const IN_LIMIT = 30;

export const CLASSIFY_DOC = { collection: 'classify', id: 'requiredatcauthors' } as const;
export const TRANSCRIPT_COLLECTION = 'atc_se_transcript';

export type EpisodeClass = 'first_cycle' | 'second_cycle' | 'standalone_preatc';
export const CLASS_LABEL: Record<EpisodeClass, string> = {
  first_cycle: 'First cycle',
  second_cycle: 'Second cycle',
  standalone_preatc: 'Standalone Pre-ATC',
};

export type SkipReason = 'no_forms' | 'self_atc' | 'unclassified';
export const SKIP_LABEL: Record<SkipReason, string> = {
  no_forms: 'no form-group 0–60 days before the episode',
  self_atc: 'Pre-ATC form is a Self-ATC',
  unclassified: 'form mix does not classify',
};

// ── shapes ────────────────────────────────────────────────────────────────────────────────

export interface RequiredAuthor { id: string; name: string; }
export interface AuthorList { authors: RequiredAuthor[]; ids: Set<string>; nameOf: Map<string, string>; }

/** One formsByClient doc, reduced to what matching needs (+ formarray for the dialog). */
export interface FormRec {
  docId: string;
  formid: string;
  formname: string;
  t: number;              // ms
  profileid: string;
  queueId: string;
  formarray?: any[];
}

/** All of one profile's forms under one queue. Its date is its EARLIEST form. */
export interface FormGroup {
  key: string;            // `${profileid}|${queueId}`
  profileid: string;
  queueId: string;
  t: number;
  forms: FormRec[];
}

export interface AtcRec {
  id: string;
  profileid: string;
  t: number;              // prescription_date, ms
  product: string;
  requiredAuthorIds: string[];
}

export interface Episode {
  profileid: string;
  atcs: AtcRec[];         // sorted ascending
  rxStart: number;
  rxEnd: number;
}

export interface MatchedEpisode {
  episode: Episode;
  group: FormGroup | null;
  gapDays: number | null; // rxStart − group date, days
  cls: EpisodeClass | null;
  skip: SkipReason | null;
}

// ── author list ───────────────────────────────────────────────────────────────────────────

/**
 * classify/requiredatcauthors → author list. Accepts
 *   { authors: [{ id, name }] }   (this screen's shape)
 *   { "<name>": "<id>", … }        (the reference requiredauthorlist.json shape)
 * Blank ids are dropped; duplicates keep the first name.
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

/** 'YYYY-MM-DD' (UTC, like the reference's iso()). */
export function isoDay(t: number | null | undefined): string {
  return t === null || t === undefined ? '' : new Date(t).toISOString().slice(0, 10);
}

/**
 * End date (inclusive) → exclusive bound at the next UTC midnight. The reference bound is
 * Date.UTC(2026, 1, 1) for an end date of 2026-01-31 — UTC, so the result does not shift
 * with the operator's time zone.
 */
export function endExclusive(endDate: string | Date): number {
  const d = typeof endDate === 'string' ? endDate : isoDay(Date.UTC(endDate.getFullYear(), endDate.getMonth(), endDate.getDate()));
  const [y, m, dd] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, dd + 1);
}

// ── forms ─────────────────────────────────────────────────────────────────────────────────

/**
 * Raw formsByClient doc → FormRec, or null when the reference would drop it (needs a
 * queueref document reference, a date and a profileid).
 */
export function toFormRec(docId: string, el: any): FormRec | null {
  const q = el?.queueref;
  const isRef = q && typeof q === 'object' && typeof q.id === 'string' && typeof q.path === 'string';
  const t = toMs(el?.date);
  if (!isRef || t === null || !el?.profileid) return null;
  return {
    docId, formid: String(el.formid ?? ''), formname: String(el.formname ?? ''), t,
    profileid: String(el.profileid), queueId: q.id,
    formarray: Array.isArray(el.formarray) ? el.formarray : [],
  };
}

/**
 * profileid → its form-groups (one per queue). Forms are sorted by date first, matching
 * the reference's orderBy('date','asc'), so group ORDER (which breaks ties in the greedy
 * match) is the same as the reference's insertion order.
 */
export function groupForms(forms: FormRec[]): Map<string, FormGroup[]> {
  const sorted = [...forms].sort((a, b) => a.t - b.t);
  const byPid = new Map<string, Map<string, FormGroup>>();
  for (const f of sorted) {
    let byQ = byPid.get(f.profileid);
    if (!byQ) { byQ = new Map(); byPid.set(f.profileid, byQ); }
    let g = byQ.get(f.queueId);
    if (!g) { g = { key: `${f.profileid}|${f.queueId}`, profileid: f.profileid, queueId: f.queueId, t: f.t, forms: [] }; byQ.set(f.queueId, g); }
    g.forms.push(f);
    g.t = Math.min(g.t, f.t);
  }
  const out = new Map<string, FormGroup[]>();
  byPid.forEach((byQ, pid) => out.set(pid, [...byQ.values()]));
  return out;
}

/**
 * formarray → displayable Q&A, same rule as the reference fetchForms + renderForms:
 * label / video / audio fields and empty values dropped; date answers → YYYY-MM-DD;
 * arrays / objects flattened to "-key: value" lines.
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

// ── ATCs ──────────────────────────────────────────────────────────────────────────────────

/**
 * Author entry → profile id. atc_alpha stores DocumentReferences (`.id`); older/other
 * shapes are a path string or `{ id }`.
 */
export function authorIdOf(e: any): string | null {
  if (!e) return null;
  if (typeof e === 'string') { const s = e.split('/').filter(Boolean); return s.length ? s[s.length - 1] : null; }
  if (typeof e.id === 'string') return e.id;
  return null;
}

/** `author` as an array, or a map { activity: [refs] } (draft shape) → flat id list. */
export function authorIds(author: any): string[] {
  if (!author) return [];
  const list: any[] = Array.isArray(author)
    ? author
    : typeof author === 'object' ? Object.values(author).flatMap((v) => (Array.isArray(v) ? v : [v])) : [];
  return [...new Set(list.map(authorIdOf).filter((x): x is string => !!x))];
}

/**
 * atc_alpha doc → AtcRec when it qualifies, else null. Reference filters, in order:
 * not deleted · status validated/null/missing · product uP!/LYL/B!G · ≥1 required author ·
 * has a prescription_date · prescribed before the end bound.
 */
export function toAtcRec(id: string, a: any, required: Set<string>, endExcl: number): AtcRec | null {
  if (!a || a.isdelete === true) return null;
  if (!isAllowedStatus(a.status)) return null;
  if (!ALLOWED_PRODUCT.includes(a.product)) return null;
  const req = authorIds(a.author).filter((x) => required.has(x));
  if (!req.length) return null;
  const t = toMs(a.prescription_date);
  if (t === null || t >= endExcl) return null;
  return { id, profileid: String(a.profileid ?? ''), t, product: a.product, requiredAuthorIds: req };
}

/**
 * Nearest-gap chaining: sort by date; an ATC joins the current episode when its gap to the
 * PREVIOUS ATC is ≤ gapDays, otherwise it starts a new one. Each profile's grouping follows
 * its own dates — there is no fixed anchor.
 */
export function clusterEpisodes(atcs: AtcRec[], gapDays: number): Episode[] {
  if (!atcs.length) return [];
  const s = [...atcs].sort((x, y) => x.t - y.t || (x.id < y.id ? -1 : 1));
  const eps: AtcRec[][] = [];
  let cur = [s[0]];
  for (let i = 1; i < s.length; i++) {
    if (s[i].t - s[i - 1].t <= gapDays * DAY_MS) cur.push(s[i]);
    else { eps.push(cur); cur = [s[i]]; }
  }
  eps.push(cur);
  return eps.map((e) => ({ profileid: e[0].profileid, atcs: e, rxStart: e[0].t, rxEnd: e[e.length - 1].t }));
}

/** Which class a form-group belongs to — reference classify(). */
export function classifyGroup(forms: FormRec[]): { cls: EpisodeClass | null; skip: SkipReason | null } {
  const ids = new Set(forms.map((f) => f.formid));
  const has = (id: string) => ids.has(id);
  if (ids.size === 1 && has(FORM_IDS.GUIDED_PRE_ATC)) {
    return forms.some((f) => /self/i.test(f.formname || ''))
      ? { cls: null, skip: 'self_atc' }
      : { cls: 'standalone_preatc', skip: null };
  }
  if (ids.size === 2 && has(FORM_IDS.GUIDED_PRE_ATC) && has(FORM_IDS.ASPIRATION)) return { cls: 'first_cycle', skip: null };
  if (ids.size === 2 && has(FORM_IDS.GUIDED_PRE_ATC) && (has(FORM_IDS.BIG) || has(FORM_IDS.UPLIFE))) return { cls: 'second_cycle', skip: null };
  return { cls: null, skip: 'unclassified' };
}

/**
 * One profile's episodes → their form-groups. Oldest episode first; each takes the closest
 * UNUSED group dated 0..windowDays before its first ATC (ties → earlier group, strict `<`
 * as in the reference). Every episode is returned — unmatched / unclassified ones carry a
 * skip reason instead of being dropped.
 */
export function matchFormGroups(episodes: Episode[], groups: FormGroup[], windowDays = MATCH_WINDOW_DAYS): MatchedEpisode[] {
  const used = new Set<number>();
  return episodes.map((ep) => {
    let best = -1, bestGap = Infinity;
    groups.forEach((g, i) => {
      if (used.has(i)) return;
      const gap = ep.rxStart - g.t;
      if (gap >= 0 && gap <= windowDays * DAY_MS && gap < bestGap) { best = i; bestGap = gap; }
    });
    if (best < 0) return { episode: ep, group: null, gapDays: null, cls: null, skip: 'no_forms' as SkipReason };
    used.add(best);
    const g = groups[best];
    const { cls, skip } = classifyGroup(g.forms);
    return { episode: ep, group: g, gapDays: Math.round(bestGap / DAY_MS), cls, skip };
  });
}

// ── rows / view ───────────────────────────────────────────────────────────────────────────

export interface TranscriptInfo { docId: string; chars: number; updatedAt: number | null; }

export interface EpisodeRow {
  key: string;                 // anchor ATC id
  profileid: string;
  participantName: string;
  cls: EpisodeClass | null;
  skip: SkipReason | null;
  atcIds: string[];
  atcs: AtcRec[];
  rxStart: number;
  rxEnd: number;
  specialistIds: string[];
  specialistNames: string[];
  group: FormGroup | null;
  formGapDays: number | null;
  formSummary: string;         // "Pre-ATC + Aspiration"
  queueId: string;
  queueName: string;
  transcript: TranscriptInfo | null;
}

export function formSummary(forms: FormRec[]): string {
  return [...new Set(forms.map((f) => FORM_SHORT_NAME[f.formid] ?? f.formname ?? f.formid))].join(' + ');
}

export function toEpisodeRow(
  m: MatchedEpisode, authors: AuthorList,
  nameOfProfile: (pid: string) => string, nameOfQueue: (qid: string) => string,
): EpisodeRow {
  const ep = m.episode;
  const ids = [...new Set(ep.atcs.flatMap((a) => a.requiredAuthorIds))];
  const names = ids.map((id) => authors.nameOf.get(id) ?? id);
  return {
    key: ep.atcs[0].id,
    profileid: ep.profileid,
    participantName: nameOfProfile(ep.profileid),
    cls: m.cls, skip: m.skip,
    atcIds: ep.atcs.map((a) => a.id),
    atcs: ep.atcs,
    rxStart: ep.rxStart, rxEnd: ep.rxEnd,
    specialistIds: ids, specialistNames: names,
    group: m.group, formGapDays: m.gapDays,
    formSummary: m.group ? formSummary(m.group.forms) : '',
    queueId: m.group?.queueId ?? '',
    queueName: m.group ? nameOfQueue(m.group.queueId) : '',
    transcript: null,
  };
}

/** Full pipeline for one profile: its qualifying ATCs + form-groups → matched episodes. */
export function buildProfileEpisodes(atcs: AtcRec[], groups: FormGroup[], gapDays: number): MatchedEpisode[] {
  return matchFormGroups(clusterEpisodes(atcs, gapDays), groups);
}

/** Split into chunks of ≤ size (Firestore in / array-contains-any cap). */
export function chunk<T>(xs: T[], size = IN_LIMIT): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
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
    if (f.transcript === 'yes' && !r.transcript) return false;
    if (f.transcript === 'no' && r.transcript) return false;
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
  skipped: number;
}

/** `rows` = classified episodes; `skipped` = the rest. */
export function tileCounts(rows: EpisodeRow[], skipped: number): Tiles {
  const c = (k: EpisodeClass) => rows.filter((r) => r.cls === k).length;
  const withT = rows.filter((r) => !!r.transcript).length;
  return {
    episodes: rows.length,
    first_cycle: c('first_cycle'), second_cycle: c('second_cycle'), standalone_preatc: c('standalone_preatc'),
    withTranscript: withT, withoutTranscript: rows.length - withT, skipped,
  };
}

// ── transcript ────────────────────────────────────────────────────────────────────────────

export function validateTranscript(text: string): { ok: boolean; chars: number; error: string | null } {
  const t = (text ?? '').trim();
  if (!t) return { ok: false, chars: 0, error: 'Paste the transcript first' };
  if (t.length < MIN_TRANSCRIPT_CHARS) {
    return { ok: false, chars: t.length, error: `Too short — ${t.length} characters (minimum ${MIN_TRANSCRIPT_CHARS})` };
  }
  return { ok: true, chars: t.length, error: null };
}

export interface Actor { uid: string | null; pid: string | null; }

/**
 * The atc_se_transcript document for one episode. Timestamps are passed in (serverTimestamp
 * sentinels at the call site) so this stays pure. `savedat`/`savedby` are written only on
 * the FIRST save, so a replace keeps who created it.
 */
export function transcriptPayload(row: EpisodeRow, text: string, gapDays: number, actor: Actor, now: unknown, isNew: boolean): Record<string, unknown> {
  const t = text.trim();
  const p: Record<string, unknown> = {
    anchoratcid: row.key,
    atcids: row.atcIds,
    profileid: row.profileid,
    participantname: row.participantName,
    class: row.cls,
    rxstart: new Date(row.rxStart),
    rxend: new Date(row.rxEnd),
    formids: row.group ? [...new Set(row.group.forms.map((f) => f.formid))] : [],
    formgroupqueueid: row.queueId || null,
    authorids: row.specialistIds,
    episodegapdays: gapDays,
    transcript_text: t,
    chars: t.length,
    source: 'paste',
    updatedby: actor,
    updatedat: now,
  };
  if (isNew) { p['savedby'] = actor; p['savedat'] = now; }
  return p;
}
