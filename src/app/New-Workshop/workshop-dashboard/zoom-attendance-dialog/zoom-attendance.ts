// Zoom call attendance from an uploaded sheet — the pure part (operator 2026-12-15).
//
// The dashboard's Zoom attendance dialog reads an Excel/CSV sheet (column A = Name, column B = Email), matches each row
// against the people ENROLLED in the workshop, and saves who attended one zoom call in workshopsettings/{workshopId}:
//
//   zoomattendance: { <the zoom call's challengeid>: { profileids, zoomsheet, sheetpath, filename, rows, uploadedat,
//                                                       uploadedby } }
//
// Everything here is a plain function (no Angular, no Firestore, no xlsx) so the matching rules are unit-tested on
// their own (zoom-attendance.unit.spec.ts). Not a component: the readiness gate asks this file for no hooks.
//
// THE MATCHING RULES (plan specs/plans/2026-12-15-zoom-attendance-upload.md):
//   · only enrolled people are candidates; each carries every name and email known for them (participant metadata
//     AND new_user_data — a person moved to existing can have two emails);
//   · 100% = the row's email is one enrolled person's email (case and spaces ignored), OR — operator 2026-12-15 — the
//     row's name is exactly the name of ONE enrolled person (case, accents, punctuation and word order ignored);
//   · but when the email is one person's and the exact name is ANOTHER's (someone joined on a family member's account),
//     the row is 99 with both offered: the admin decides;
//   · otherwise a name similarity of 0–99 (99 = an exact name or email that more than one enrolled person has); the best
//     few at or above SUGGEST_MIN are offered, and nothing below 100 is saved unless the admin picks a person;
//   · Zoom's "Display (Original Name)": the bracketed name is tried as well as the display name.

/** Sheets bigger than this are refused before they are read. */
export const SHEET_MAX_BYTES = 5 * 1024 * 1024;
/** What the file picker accepts. */
export const SHEET_EXTENSIONS = ['.xlsx', '.xls', '.csv'];
/** Suggestions below this score are not offered (the admin can still pick anyone enrolled). */
export const SUGGEST_MIN = 50;
/** How many suggestions a row offers. */
export const SUGGEST_MAX = 3;

/** One enrolled person, as the matcher sees them. `name` / `email` are what the dashboard shows for them. */
export interface AttendancePerson {
  profileid: string;
  name: string;
  email: string;
  /** Every name known for them (normalised duplicates removed). */
  names: string[];
  /** Every email known for them. */
  emails: string[];
}

/** One sheet row worth matching. `row` is the 1-based row number in the sheet, for the admin. */
export interface SheetRow { row: number; name: string; email: string; }

export interface Suggestion { person: AttendancePerson; score: number; }

export interface RowMatch {
  row: SheetRow;
  /** 0–100. */
  score: number;
  /** What the score came from. */
  via: 'email' | 'name' | 'none';
  /** The email is one enrolled person's and the exact name another's: 99, both suggested. */
  conflict?: boolean;
  /** The 100% person, or null. */
  person: AttendancePerson | null;
  /** Below 100: the best few, highest first. Empty at 100. */
  suggestions: Suggestion[];
}

/** One zoom call's saved attendance, as read back from workshopsettings. */
export interface SavedAttendance {
  profileids: string[];
  zoomsheet: string;
  sheetpath: string;
  filename: string;
  rows: number;
  uploadedat: Date | null;
  uploadedby: string;
}

// ───────────────────────────── normalising ─────────────────────────────

/**
 * Lower case, spaces and "mailto:" removed. A cell pasted from a mail client ("Anita Rao <anita@x.co>", "anita@x.co;")
 * gives just the address.
 */
export function normEmail(value: unknown): string {
  let s = String(value ?? '').trim();
  const angled = s.match(/<([^<>]*@[^<>]*)>/);
  if (angled) s = angled[1];
  // "a@x.co; b@y.co" or a trailing separator: the first part that has an "@".
  const part = s.split(/[,;]/).find(x => x.includes('@'));
  if (part !== undefined) s = part;
  return s.replace(/^\s*mailto:/i, '').replace(/\s+/g, '').replace(/\.+$/, '').toLowerCase();
}

/**
 * Lower case, Latin accents and "(…)" removed, punctuation → space, words sorted — so "Rao, Anita (iPhone)" = "anita rao".
 * Other scripts' vowel signs stay inside their word (Tamil ராம் and மீரா must not both become "ம ர").
 */
export function normName(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(' ');
}

function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// ───────────────────────────── similarity ─────────────────────────────

/**
 * A string and its letter pairs, worked out once (matching compares every row with every enrolled name). Each pair is
 * one number (two UTF-16 codes), sorted, so two names are compared by walking both lists once — no string keys.
 */
interface Grams { s: string; g: Float64Array; }
function grams(s: string): Grams {
  const g = new Float64Array(Math.max(0, s.length - 1));
  for (let i = 0; i < s.length - 1; i++) g[i] = s.charCodeAt(i) * 65536 + s.charCodeAt(i + 1);
  g.sort();
  return { s, g };
}

/** Dice coefficient over character pairs, 0–1. */
function dice(a: Grams, b: Grams): number {
  if (!a.s || !b.s) return 0;
  if (a.s === b.s) return 1;
  const A = a.g, B = b.g;
  if (!A.length || !B.length) return 0;
  let common = 0, i = 0, j = 0;
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { common++; i++; j++; } else if (A[i] < B[j]) i++; else j++;
  }
  return (2 * common) / (A.length + B.length);
}

/** A normalised name, ready to compare. */
interface PreparedName { norm: string; whole: Grams; words: Grams[]; }
function prepareName(norm: string): PreparedName {
  return { norm, whole: grams(norm.replace(/ /g, '')), words: norm ? norm.split(' ').map(grams) : [] };
}

function similarity(a: PreparedName, b: PreparedName): number {
  if (!a.norm || !b.norm) return 0;
  if (a.norm === b.norm) return 1;
  const whole = dice(a.whole, b.whole);
  const [short, long] = a.words.length <= b.words.length ? [a.words, b.words] : [b.words, a.words];
  let sum = 0;
  for (const w of short) {
    let best = 0;
    for (const x of long) { best = Math.max(best, dice(w, x)); if (best === 1) break; }
    sum += best;
  }
  // Words of the longer name that nothing matched count against it, but gently: a sheet often drops a surname.
  const words = sum / (short.length + (long.length - short.length) * 0.5);
  return Math.max(whole, words);
}

/**
 * How alike two names are, 0–1, on their normalised forms. The better of: the whole names compared letter-pair by
 * letter-pair (spaces dropped, so "Anitha R" ≈ "Anita Rao"), and the words they share, each word matched to its
 * closest word in the other name (so a missing surname costs less than a different first name).
 */
export function nameSimilarity(a: string, b: string): number {
  return similarity(prepareName(normName(a)), prepareName(normName(b)));
}

/**
 * The names a sheet cell stands for, normalised: the name without its "(…)", and — Zoom writes "Display (Original
 * Name)" when someone renamed themselves — what is inside the brackets. Duplicates and empties dropped.
 */
export function nameCandidates(value: unknown): string[] {
  const raw = String(value ?? '');
  const out: string[] = [];
  const add = (n: string) => { if (n && !out.includes(n)) out.push(n); };
  add(normName(raw));
  for (const m of raw.matchAll(/\(([^)]*)\)/g)) add(normName(m[1]));
  return out;
}

// ───────────────────────────── people ─────────────────────────────

/**
 * The enrolled people, with every name and email known for them. `shown` is the dashboard's profile map (participant
 * metadata, with still-new users replaced by their new_user_data doc); `newUsers` is the whole new_user_data map — a
 * person moved to existing keeps their metadata in `shown` but may have another email in `newUsers`.
 */
export function attendancePeople(
  enrolledIds: readonly string[],
  shown: Record<string, any> | null | undefined,
  newUsers: Record<string, any> | null | undefined,
): AttendancePerson[] {
  const seen = new Set<string>();
  const out: AttendancePerson[] = [];
  for (const raw of enrolledIds || []) {
    const id = String(raw ?? '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const a = shown?.[id] || {};
    const b = newUsers?.[id] || {};
    const names: string[] = [];
    const emails: string[] = [];
    for (const n of [a.name, b.name]) {
      const s = String(n ?? '').trim();
      if (s && !names.some(x => normName(x) === normName(s))) names.push(s);
    }
    for (const e of [a.email, b.email]) {
      const s = String(e ?? '').trim();
      if (s && !emails.some(x => normEmail(x) === normEmail(s))) emails.push(s);
    }
    out.push({
      profileid: id,
      name: String(a.name ?? b.name ?? '').trim() || names[0] || '',
      email: String(a.email ?? b.email ?? '').trim() || emails[0] || '',
      names, emails,
    });
  }
  return out;
}

// ───────────────────────────── the sheet ─────────────────────────────

function cell(v: unknown): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim();
}

/** A header cell: "Name", "Full name", Zoom's "Name (Original Name)" / "User Email", "Email-ID", "Attendee Email", … */
function isHeader(name: string, email: string): boolean {
  const n = name.replace(/\([^)]*\)/g, ' ').trim().toLowerCase();
  const e = email.replace(/\([^)]*\)/g, ' ').trim().toLowerCase();
  return /^((participant|attendee|user|guest)\s*)?(full\s*|display\s*)?name$/.test(n)
    || /^((participant|attendee|user|guest)\s*)?e-?mail(\s*[- ]?(address|id))?$/.test(e);
}

/**
 * The rows worth matching, from `sheet_to_json(ws, { header: 1 })` output limited to columns A:B. A header row
 * (Name / Email) is skipped wherever it is the first filled row; blank rows, and rows with neither a name nor an email
 * (a "-" or "N/A" alone), are skipped. A row is a repeat — Zoom lists a person again on every rejoin — only when its
 * email AND its name are both the same as an earlier row's; rows that share an email but not a name (a family on one
 * account) are all kept.
 */
export function sheetRows(rows: readonly (readonly unknown[])[] | null | undefined): SheetRow[] {
  const out: SheetRow[] = [];
  const seen = new Set<string>();
  let firstFilled = true;
  (rows || []).forEach((r, i) => {
    const name = cell(r?.[0]);
    const email = cell(r?.[1]);
    if (!name && !email) return;
    if (firstFilled) {
      firstFilled = false;
      if (isHeader(name, email)) return;
    }
    const e = normEmail(email);
    const emailKey = looksLikeEmail(e) ? e : '';
    const nameKey = nameCandidates(name).join('|');
    if (!emailKey && !nameKey) return;
    const key = `${emailKey} ${nameKey}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ row: i + 1, name, email });
  });
  return out;
}

// ───────────────────────────── matching ─────────────────────────────

function indexBy(people: readonly AttendancePerson[], keysOf: (p: AttendancePerson) => string[]): Map<string, AttendancePerson[]> {
  const idx = new Map<string, AttendancePerson[]>();
  for (const p of people) {
    for (const k of new Set(keysOf(p).filter(Boolean))) {
      const list = idx.get(k);
      if (list) list.push(p); else idx.set(k, [p]);
    }
  }
  return idx;
}

/** Match every sheet row against the enrolled people. Pure: same input, same output. */
export function matchRows(rows: readonly SheetRow[], people: readonly AttendancePerson[]): RowMatch[] {
  const byEmail = indexBy(people, p => p.emails.map(normEmail));
  const byName = indexBy(people, p => p.names.map(normName));
  // Every enrolled name prepared once, not once per row.
  const prepared = people.map(p => p.names.map(n => prepareName(normName(n))));
  return rows.map((row): RowMatch => {
    const e = normEmail(row.email);
    const emailHits = e && looksLikeEmail(e) ? byEmail.get(e) || [] : [];
    const cands = nameCandidates(row.name);
    const nameHits: AttendancePerson[] = [];
    for (const n of cands) for (const p of byName.get(n) || []) if (!nameHits.includes(p)) nameHits.push(p);
    const nameOther = nameHits.length === 1 && emailHits.length === 1 && nameHits[0] !== emailHits[0];
    if (emailHits.length === 1 && !nameOther) return { row, score: 100, via: 'email', person: emailHits[0], suggestions: [] };
    // An exact name only one enrolled person has: 100 — with no known email, or with an email they share with others.
    if (nameHits.length === 1 && (emailHits.length === 0 || (emailHits.length > 1 && emailHits.includes(nameHits[0])))) {
      return { row, score: 100, via: 'name', person: nameHits[0], suggestions: [] };
    }
    // Below 100. An exact name or email that points at more than one enrolled person is 99, so they top the suggestions.
    const shared = new Set([...emailHits, ...nameHits].map(p => p.profileid));
    const rowNames = cands.map(prepareName);
    const scored: Suggestion[] = [];
    people.forEach((p, k) => {
      let s = 0;
      if (shared.has(p.profileid)) s = 99;
      else if (rowNames.length) {
        let best = 0;
        for (const a of rowNames) for (const b of prepared[k]) { best = Math.max(best, similarity(a, b)); if (best === 1) break; }
        s = Math.min(98, Math.round(best * 100));
      }
      if (s >= SUGGEST_MIN) scored.push({ person: p, score: s });
    });
    scored.sort((x, y) => y.score - x.score || x.person.name.localeCompare(y.person.name));
    const suggestions = scored.slice(0, SUGGEST_MAX);
    const score = suggestions[0]?.score || 0;
    const via = !score ? 'none' : emailHits.length && !nameHits.length ? 'email' : 'name';
    return { row, score, via, person: null, suggestions, ...(nameOther ? { conflict: true } : {}) };
  });
}

/**
 * Who gets saved: every 100% row's person, plus every row below 100% that the admin picked a person for (`picks`:
 * row index → profileid; '' or anything not enrolled = skipped). Each person once, in sheet order.
 */
export function attendanceToSave(matches: readonly RowMatch[], picks: ReadonlyMap<number, string>, people: readonly AttendancePerson[]): string[] {
  const enrolled = new Set(people.map(p => p.profileid));
  const out: string[] = [];
  const seen = new Set<string>();
  matches.forEach((m, i) => {
    const id = m.score === 100 && m.person ? m.person.profileid : (picks.get(i) || '');
    if (id && enrolled.has(id) && !seen.has(id)) { seen.add(id); out.push(id); }
  });
  return out;
}

export interface MatchCounts { total: number; full: number; partial: number; none: number; }

export function matchCounts(matches: readonly RowMatch[]): MatchCounts {
  let full = 0, partial = 0, none = 0;
  for (const m of matches) {
    if (m.score === 100) full++;
    else if (m.suggestions.length) partial++;
    else none++;
  }
  return { total: matches.length, full, partial, none };
}

// ───────────────────────────── storage + the saved doc ─────────────────────────────

/** Firestore refuses a document over 1 MiB; an upload that would take the settings doc past this is refused first. */
export const SETTINGS_DOC_SAFE_BYTES = 900 * 1024;

/**
 * Roughly how many bytes Firestore counts for a value (strings: length + 1; numbers, dates: 8; maps: each key + its
 * value). Enough to stop well before the 1 MiB limit. Never throws (references and timestamps are not walked).
 */
export function firestoreSizeEstimate(value: unknown, depth = 0): number {
  if (value === null || value === undefined || typeof value === 'boolean') return 1;
  if (typeof value === 'number') return 8;
  if (typeof value === 'string') return value.length + 1;
  if (depth > 20) return 16;
  if (Array.isArray(value)) return value.reduce((n: number, v) => n + firestoreSizeEstimate(v, depth + 1), 0);
  if (value instanceof Date) return 8;
  const v = value as any;
  if (typeof v.toDate === 'function' || typeof v.isEqual === 'function') return typeof v.path === 'string' ? v.path.length + 16 : 16;
  let n = 0;
  for (const k of Object.keys(v)) n += k.length + 1 + firestoreSizeEstimate(v[k], depth + 1);
  return n;
}

/** The file's extension when the picker accepts it, else ''. */
export function sheetExtension(fileName: string): string {
  const lower = String(fileName || '').toLowerCase();
  return SHEET_EXTENSIONS.find(ext => lower.endsWith(ext)) || '';
}

/** Where the sheet is stored: one folder per workshop and zoom call, the upload time first so names never collide. */
export function sheetStoragePath(workshopId: string, callKey: string, fileName: string, millis: number): string {
  const safe = (s: string) => String(s || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'x';
  return `workshop/zoomattendance/${safe(workshopId)}/${safe(callKey)}/${millis}_${safe(fileName) || 'sheet'}`;
}

/** The key a zoom call's attendance is saved under: its challengeid. null when it has none (saved before ids existed). */
export function zoomCallKey(challenge: any): string | null {
  if (challenge?.type !== 'zoomcall') return null;
  const id = String(challenge?.challengeid ?? '').trim();
  return id || null;
}

function toDate(v: any): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v?.toDate === 'function') return v.toDate();
  if (typeof v?.seconds === 'number') return new Date(v.seconds * 1000);
  return null;
}

/** One saved entry, read defensively. null when it is not a saved upload. */
export function readSavedAttendance(raw: any): SavedAttendance | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.profileids)) return null;
  const ids: string[] = [];
  for (const v of raw.profileids) {
    const id = String(v ?? '').trim();
    if (id && !ids.includes(id)) ids.push(id);
  }
  return {
    profileids: ids,
    zoomsheet: String(raw.zoomsheet ?? ''),
    sheetpath: String(raw.sheetpath ?? ''),
    filename: String(raw.filename ?? ''),
    rows: Number(raw.rows) || 0,
    uploadedat: toDate(raw.uploadedat),
    uploadedby: String(raw.uploadedby ?? ''),
  };
}

/** Every zoom call's saved attendance on a workshopsettings doc, by the zoom call's key. */
export function readZoomAttendance(settings: any): Record<string, SavedAttendance> {
  const out: Record<string, SavedAttendance> = {};
  const raw = settings?.zoomattendance;
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(raw)) {
    const saved = readSavedAttendance(raw[key]);
    if (saved) out[key] = saved;
  }
  return out;
}
