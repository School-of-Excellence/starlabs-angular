// EiFlix KPI dashboard — the reads (2026-12-07; plan specs/plans/2026-12-07-eiflix-kpi-dashboard.md).
//
// READ-ONLY. Three date-range reads, each through Firestore's REST runQuery with a field mask (`select`), so a 30-day
// window of watch sessions downloads a few short fields per document instead of whole documents. They are sent with
// the signed-in user's ID token, so the normal security rules apply (the same pattern as
// workshop-access/participant-directory-light.ts; emulator builds send them to the emulator).
// Each window is cut into slices read in parallel, each slice in pages ordered by (field, document name).
// Not a component (no hooks).
import type { FirebaseApp } from 'firebase/app';
import { environment } from '../../../environments/environment';
import { runQueryUrl } from '../workshop-access/participant-directory-light';
import { InstallDay, LoginRow, PaidRow, PaymentRow, SignupRow, WatchRow, parsePlayhead, phoneOs, signupSurface, watchKind } from './eiflix-kpi.engine';

export const PAGE_SIZE = 5000;
const PAGE_TIMEOUT_MS = 90_000;

export interface RangeSpec { collection: string; field: string; select: string[]; }

export const SIGNUPS: RangeSpec = { collection: 'new_user_data', field: 'created', select: ['created', 'platform_name'] };
export const WATCHES: RangeSpec = {
  collection: 'content analytics', field: 'logdate',
  select: ['profileid', 'videoid', 'videoname', 'totaltimespend', 'lastwatchedtime', 'totalruntime', 'platform_name', 'logdate'],
};
export const LOGINS: RangeSpec = { collection: 'loginlog', field: 'date', select: ['app', 'device_os', 'profileid', 'date', 'eiflixweb'] };

/** New users moved to paid, by the day they were moved (2026-12-16). */
export const PAID: RangeSpec = { collection: 'new_user_data', field: 'movedon', select: ['movedon', 'movedtoexist', 'platform_name'] };
/** Master Class payments, by payment day. The status is checked in code: a second filter would need an index. */
export const PAYMENTS: RangeSpec = { collection: 'workshoppaymentlog', field: 'datetime', select: ['datetime', 'status', 'amountRupees', 'profileid'] };

/** One page of `spec` with from ≤ field < to, after the cursor (the last document's field value + name). */
export function rangeQuery(spec: RangeSpec, from: Date, to: Date, after: { value: any; name: string } | null, pageSize = PAGE_SIZE): any {
  const ts = (d: Date) => ({ timestampValue: d.toISOString() });
  const q: any = {
    from: [{ collectionId: spec.collection }],
    select: { fields: spec.select.map(fieldPath => ({ fieldPath })) },
    where: {
      compositeFilter: {
        op: 'AND',
        filters: [
          { fieldFilter: { field: { fieldPath: spec.field }, op: 'GREATER_THAN_OR_EQUAL', value: ts(from) } },
          { fieldFilter: { field: { fieldPath: spec.field }, op: 'LESS_THAN', value: ts(to) } },
        ],
      },
    },
    orderBy: [
      { field: { fieldPath: spec.field }, direction: 'ASCENDING' },
      { field: { fieldPath: '__name__' }, direction: 'ASCENDING' },
    ],
    limit: pageSize,
  };
  if (after) q.startAt = { values: [after.value, { referenceValue: after.name }], before: false };
  return { structuredQuery: q };
}

/** A REST typed value → plain JS (timestamps → Date). */
export function restValue(v: any): any {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return !!v.booleanValue;
  if ('nullValue' in v) return null;
  return undefined;
}

export interface RawDoc { id: string; name: string; f: Record<string, any>; raw: Record<string, any>; }

/** The documents of one runQuery response. Throws on an error row. */
export function parseRows(body: unknown): RawDoc[] {
  const out: RawDoc[] = [];
  for (const row of Array.isArray(body) ? body : []) {
    if (row?.error) throw new Error(row.error.message || 'runQuery failed');
    const d = row?.document;
    if (!d || typeof d.name !== 'string') continue;
    const raw = d.fields || {};
    const f: Record<string, any> = {};
    for (const k of Object.keys(raw)) f[k] = restValue(raw[k]);
    out.push({ id: d.name.slice(d.name.lastIndexOf('/') + 1), name: d.name, f, raw });
  }
  return out;
}

/** Split [from, to) into `n` equal slices. */
export function slices(from: Date, to: Date, n: number): Array<[Date, Date]> {
  const a = from.getTime(), b = to.getTime();
  if (n <= 1 || b <= a) return [[from, to]];
  const step = Math.ceil((b - a) / n);
  const out: Array<[Date, Date]> = [];
  for (let t = a; t < b; t += step) out.push([new Date(t), new Date(Math.min(b, t + step))]);
  return out;
}

export interface ReadContext { url: string; token: string; }

export function readContext(app: FirebaseApp, token: string): ReadContext {
  const projectId = app?.options?.projectId;
  if (!projectId || !token) throw new Error('No project or no signed-in user.');
  const env = environment as any;
  const emu = env?.useEmulators ? env?.emulators?.firestore : null;
  return { url: runQueryUrl(projectId, emu), token };
}

async function readSlice(ctx: ReadContext, spec: RangeSpec, from: Date, to: Date): Promise<RawDoc[]> {
  const out: RawDoc[] = [];
  let after: { value: any; name: string } | null = null;
  for (let page = 0; page < 500; page++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PAGE_TIMEOUT_MS);
    let body: unknown;
    try {
      const res = await fetch(ctx.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.token}` },
        body: JSON.stringify(rangeQuery(spec, from, to, after)),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`${spec.collection} read failed: HTTP ${res.status}`);
      body = await res.json();
    } finally {
      clearTimeout(timer);
    }
    const rows = parseRows(body);
    out.push(...rows);
    if (rows.length < PAGE_SIZE) return out;
    const last = rows[rows.length - 1];
    after = { value: last.raw[spec.field], name: last.name };
  }
  return out;
}

/** Every document of `spec` with from ≤ field < to, read as `parts` parallel slices. */
export async function readRange(ctx: ReadContext, spec: RangeSpec, from: Date, to: Date, parts = 1): Promise<RawDoc[]> {
  const chunks = await Promise.all(slices(from, to, parts).map(([a, b]) => readSlice(ctx, spec, a, b)));
  return chunks.flat();
}

// ─────────────────────────── rows ───────────────────────────

export function toSignup(d: RawDoc): SignupRow | null {
  const created = d.f['created'];
  if (!(created instanceof Date)) return null;
  return { id: d.id, created, surface: signupSurface(d.f['platform_name']) };
}

/** A content analytics doc → a watch row, or null when it is not EiFlix (Breakthroughs, Solar Voice, no platform). */
export function toWatch(d: RawDoc): WatchRow | null {
  const kind = watchKind(d.f['platform_name']);
  const at = d.f['logdate'];
  if (!kind || !(at instanceof Date)) return null;
  return {
    profileid: (d.f['profileid'] ?? '').toString().trim(),
    videoid: (d.f['videoid'] ?? '').toString().trim(),
    videoname: (d.f['videoname'] ?? '').toString().trim(),
    seconds: Number(d.f['totaltimespend']) || 0,
    playhead: parsePlayhead(d.f['lastwatchedtime']),
    runtime: Number(d.f['totalruntime']) || 0,
    kind,
    at,
  };
}

/** A loginlog doc → an EiFlix APP login (the phone app writes app 'EiFlix'; web rows are left out). */
export function toAppLogin(d: RawDoc): LoginRow | null {
  const app = (d.f['app'] ?? '').toString().trim().toLowerCase();
  const at = d.f['date'];
  if (app !== 'eiflix' || d.f['eiflixweb'] === true || !(at instanceof Date)) return null;
  const profileid = (d.f['profileid'] ?? '').toString().trim();
  if (!profileid) return null;
  return { profileid, at, os: phoneOs(d.f['device_os']) };
}

/** A new user marked as moved, with the day it happened → a paid row (the operations dashboard's "New Users to Paid"). */
export function toPaid(d: RawDoc): PaidRow | null {
  const at = d.f['movedon'];
  if (d.f['movedtoexist'] !== true || !(at instanceof Date)) return null;
  return { at, surface: signupSurface(d.f['platform_name']) };
}

/** A captured payment → a row; any other status is not a purchase. An unreadable amount counts as ₹0, as on the ops card. */
export function toPayment(d: RawDoc): PaymentRow | null {
  const at = d.f['datetime'];
  if ((d.f['status'] ?? '').toString().trim().toLowerCase() !== 'captured' || !(at instanceof Date)) return null;
  const rupees = Number(d.f['amountRupees']);
  return { at, rupees: Number.isFinite(rupees) ? rupees : 0, profileid: (d.f['profileid'] ?? '').toString().trim() };
}

const keep = <T>(rows: Array<T | null>): T[] => rows.filter((r): r is T => r !== null);

// ─────────────────────────── KPI 1: installs ───────────────────────────
// eiflixinstalls/{yyyy-MM-dd} (cloud function eiflixStoreInstalls): a handful of small docs, one per day, keyed by a
// `date` string. Only the three numbers the card shows are downloaded (nested field mask).

export const INSTALLS_SELECT = ['date', 'android.newusers', 'ios.firsttimedownloads', 'androidtv.newusers'];

/** The eiflixinstalls days from `fromDay` (yyyy-MM-dd) on; with `toDay`, only the days before it (an older-days read). */
export function installsQuery(fromDay: string, toDay?: string): any {
  const gte = { fieldFilter: { field: { fieldPath: 'date' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: fromDay } } };
  const where = toDay
    ? { compositeFilter: { op: 'AND', filters: [gte, { fieldFilter: { field: { fieldPath: 'date' }, op: 'LESS_THAN', value: { stringValue: toDay } } }] } }
    : gte;
  return {
    structuredQuery: {
      from: [{ collectionId: 'eiflixinstalls' }],
      select: { fields: INSTALLS_SELECT.map(fieldPath => ({ fieldPath })) },
      where,
      orderBy: [{ field: { fieldPath: 'date' }, direction: 'ASCENDING' }],
      limit: 400,
    },
  };
}

/** An eiflixinstalls doc → a day; a store that has not reported the day is null. */
export function toInstallDay(d: RawDoc): InstallDay | null {
  const date = d.f['date'];
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const num = (part: string, field: string): number | null => {
    const v = restValue(d.raw[part]?.mapValue?.fields?.[field]);
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  };
  return { date, android: num('android', 'newusers'), ios: num('ios', 'firsttimedownloads'), tv: num('androidtv', 'newusers') };
}

export async function readInstalls(ctx: ReadContext, fromDay: string, toDay?: string): Promise<InstallDay[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), PAGE_TIMEOUT_MS);
  try {
    const res = await fetch(ctx.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.token}` },
      body: JSON.stringify(installsQuery(fromDay, toDay)),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`eiflixinstalls read failed: HTTP ${res.status}`);
    return keep(parseRows(await res.json()).map(toInstallDay));
  } finally {
    clearTimeout(timer);
  }
}

export async function readSignups(ctx: ReadContext, from: Date, to: Date): Promise<SignupRow[]> {
  return keep((await readRange(ctx, SIGNUPS, from, to, 1)).map(toSignup));
}
export async function readWatches(ctx: ReadContext, from: Date, to: Date): Promise<WatchRow[]> {
  return keep((await readRange(ctx, WATCHES, from, to, 6)).map(toWatch));
}
export async function readAppLogins(ctx: ReadContext, from: Date, to: Date): Promise<LoginRow[]> {
  return keep((await readRange(ctx, LOGINS, from, to, 3)).map(toAppLogin));
}
export async function readPaid(ctx: ReadContext, from: Date, to: Date): Promise<PaidRow[]> {
  return keep((await readRange(ctx, PAID, from, to, 1)).map(toPaid));
}
export async function readPayments(ctx: ReadContext, from: Date, to: Date): Promise<PaymentRow[]> {
  return keep((await readRange(ctx, PAYMENTS, from, to, 1)).map(toPayment));
}

// ─────────────────────────── older days for a custom range (2026-12-09) ───────────────────────────
// On open each collection is read for the presets' window (the "base" read, which reaches up to now). A custom range
// that needs other days reads only the parts of its own span [from, to) that are neither in memory nor already being
// read, each as a separate chunk [from, to). Memory is a list of separate spans (review fix 2026-12-09): an old, short
// range reads its own days only, not every day between it and the base read.

export interface Span { from: Date; to: Date; }
export interface Chunk extends Span { state: 'loading' | 'ready' | 'failed'; }

/** A span's end that means "up to now and beyond" (the base read and app logins). */
export const OPEN_END = new Date(8.64e15);

/**
 * The parts of `need` not covered by any of `spans`, oldest first ([] when it is all covered). Called with every chunk
 * (in memory, being read or failed) it is what to read: a failed chunk is read again only by Try again.
 */
export function missingSpans(need: Span, spans: readonly Span[]): Span[] {
  const out: Span[] = [];
  let cursor = need.from.getTime();
  const end = need.to.getTime();
  const sorted = spans.filter(s => s.to.getTime() > s.from.getTime()).slice().sort((a, b) => a.from.getTime() - b.from.getTime());
  for (const s of sorted) {
    if (cursor >= end) break;
    if (s.to.getTime() <= cursor) continue;
    if (s.from.getTime() > cursor) out.push({ from: new Date(cursor), to: new Date(Math.min(s.from.getTime(), end)) });
    cursor = Math.max(cursor, s.to.getTime());
  }
  if (cursor < end) out.push({ from: new Date(cursor), to: new Date(end) });
  return out.filter(g => g.to.getTime() > g.from.getTime());
}

/** Whether `need` is in memory ('ready'), still being read ('loading'), or a read it waits for failed ('failed'). */
export function coverageState(need: Span, chunks: readonly Chunk[]): 'ready' | 'loading' | 'failed' {
  const gaps = missingSpans(need, chunks.filter(c => c.state === 'ready'));
  if (!gaps.length) return 'ready';
  const overlaps = (c: Span, g: Span) => c.from.getTime() < g.to.getTime() && c.to.getTime() > g.from.getTime();
  return chunks.some(c => c.state === 'failed' && gaps.some(g => overlaps(c, g))) ? 'failed' : 'loading';
}
