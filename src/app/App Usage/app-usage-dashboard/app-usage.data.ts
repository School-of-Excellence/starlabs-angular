/**
 * App Usage Dashboard — live data (READ-ONLY, except the one approved write: addNote → remarks).
 * Spec: specs/plans/2026-12-23-app-usage-dashboard.md §6. Every count has a list behind it built
 * from the same rule, so a number and its people can never disagree.
 *
 * Who counts (P): participant metadata, testuser == false, customerstatus 'active' or 'non active',
 * plus 'discontinued' only if they used the phone app in the 30 days before the week end.
 * Week: Friday 20:00 IST → Friday 20:00 IST, always the last completed one.
 */
import { Injectable, inject, signal } from '@angular/core';
import {
  Firestore, collection, query, where, getDocs, getCountFromServer, documentId, doc, updateDoc, arrayUnion,
  limit, DocumentData, QueryDocumentSnapshot, Timestamp,
} from '@angular/fire/firestore';
import { Auth } from '@angular/fire/auth';
import { environment } from '../../../environments/environment';
import type { Group } from './app-usage.util';

export type St = 'active' | 'non active' | 'discontinued';
export const ST_LABEL: Record<St, 'Active' | 'Non active' | 'Discontinued'> = { active: 'Active', 'non active': 'Non active', discontinued: 'Discontinued' };
const LABEL_ST: Record<string, St> = { Active: 'active', 'Non active': 'non active', Discontinued: 'discontinued' };
export const NO_JOURNEY = '(no journey)';
const PM = 'participant metadata';
const DAY = 864e5;
const IST = 330 * 60 * 1000;

export interface Remark { date: Date | null; note: string; givenby: string }
export interface LP {
  id: string; n: string; email: string; phone: string;
  st: St; s: 'Active' | 'Non active' | 'Discontinued'; j: string; reg: boolean;
  remarks: Remark[];
  g: Group;               // this week's group
  last: number | null;    // last phone-app use known (ms)
  h24?: boolean; isNew?: boolean;
  ob?: number | null;     // latest onboarding (ms)
  mo?: number;            // months before the current month (IST) of `ob`
}

/** Friday 20:00 IST week. weeksAgo 0 = last completed week. Mirrors appUsageCrashStats.reportWeek. */
export function reportWeek(now = new Date(), weeksAgo = 0): { S: number; E: number } {
  const ist = new Date(now.getTime() + IST);
  const back = (ist.getUTCDay() - 5 + 7) % 7;
  let endIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - back, 20, 0, 0);
  if (endIst > ist.getTime()) endIst -= 7 * DAY;
  const E = endIst - IST - weeksAgo * 7 * DAY;
  return { S: E - 7 * DAY, E };
}

/** Phone app record? (web app writes deviceinfo.userAgent / a capitalised device_os) */
export function isMobile(d: DocumentData): boolean {
  const info = d['deviceinfo'] || {};
  if (info.userAgent) return false;
  if (d['device_os'] === 'android' || d['device_os'] === 'ios') return true;
  if (d['device_os']) return false;
  return !!(info.manufacturer || info.brand || info.systemName || info.utsname);
}

const ms = (v: unknown): number | null => (v instanceof Timestamp ? v.toMillis() : v && typeof (v as any).toMillis === 'function' ? (v as any).toMillis() : null);
const low = (s: unknown) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
const refId = (r: any): string | null => (r && typeof r === 'object' && 'id' in r ? r.id : typeof r === 'string' ? r.split('/').pop() || null : null);
const chunk = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
async function pool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

/** Firestore REST value → plain value (only the types loginlog rows carry; timestamps become Timestamp). */
function decode(fields: Record<string, any>): DocumentData {
  const val = (v: any): unknown =>
    v == null ? null
    : 'stringValue' in v ? v.stringValue
    : 'timestampValue' in v ? Timestamp.fromMillis(Date.parse(v.timestampValue))
    : 'mapValue' in v ? decode(v.mapValue.fields || {})
    : 'integerValue' in v ? Number(v.integerValue)
    : 'doubleValue' in v ? v.doubleValue
    : 'booleanValue' in v ? v.booleanValue
    : 'referenceValue' in v ? v.referenceValue
    : null;
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, val(v)]));
}

@Injectable({ providedIn: 'root' })
export class AppUsageData {
  private fs = inject(Firestore);
  private auth = inject(Auth);

  readonly state = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  readonly error = signal('');
  readonly newState = signal<'loading' | 'ok' | 'na'>('loading');
  /** bumps when any loaded data changes, so computed() in the screen re-reads counts */
  readonly ver = signal(0);

  week = reportWeek();
  journeyName = new Map<string, string>();      // journey id → name
  journeys: string[] = [];                       // names, incl. NO_JOURNEY
  /** server counts: srv[st][journeyName | '*'] = { t: total, r: registered } (active / non active only) */
  private srv: Record<'active' | 'non active', Record<string, { t: number; r: number }>> = { active: {}, 'non active': {} };
  /** people in P who used the phone app in M30 (incl. discontinued), keyed by profileid */
  users = new Map<string, LP>();
  /** people in P who opened the app in the last 24 h (live) */
  h24 = new Map<string, LP>();
  private all?: Promise<LP[]>;                   // every active / non active participant (loaded on demand)
  range: { r: string; people: LP[] } | null = null;

  // ------------------------------------------------------------------ load
  async load(): Promise<void> {
    if (this.state() === 'loading' || this.state() === 'ready') return;
    this.state.set('loading');
    try {
      this.week = reportWeek();
      const { S, E } = this.week, M = E - 30 * DAY, now = Date.now();
      await this.loadJourneys();
      const [, usage] = await Promise.all([this.loadServerCounts(), this.loadUsage(M, E, now)]);
      await this.buildUsers(usage, S, E, M, now);
      this.state.set('ready');
      this.ver.update(v => v + 1);
      this.loadNewUsers(S).then(() => this.ver.update(v => v + 1));
    } catch (e: any) {
      console.error('App usage load failed', e);
      this.error.set(e?.message || String(e));
      this.state.set('error');
    }
  }

  private async loadJourneys() {
    const snap = await getDocs(collection(this.fs, 'journey'));
    snap.docs.forEach(d => this.journeyName.set(d.id, (d.get('journey') as string) || d.id));
  }

  private journeyOf(d: DocumentData, st: St): string {
    const id = st === 'active' ? d['activejourney'] : st === 'non active' ? d['lastcompletedjourney'] : d['lastsubscribedjourney'];
    return (id && this.journeyName.get(id)) || NO_JOURNEY;
  }

  /** ~4 small server counts per journey + 4 totals. Needs the firebaseuserref composite indexes. */
  private async loadServerCounts() {
    const pm = collection(this.fs, PM);
    const base = (st: St) => [where('customerstatus', '==', st), where('testuser', '==', false)];
    const reg = where('firebaseuserref', '!=', null);
    const ids = [...this.journeyName.keys()];
    type Job = { st: 'active' | 'non active'; key: string; kind: 't' | 'r'; q: any };
    const jobs: Job[] = [];
    for (const st of ['active', 'non active'] as const) {
      const field = st === 'active' ? 'activejourney' : 'lastcompletedjourney';
      jobs.push({ st, key: '*', kind: 't', q: query(pm, ...base(st)) }, { st, key: '*', kind: 'r', q: query(pm, ...base(st), reg) });
      for (const id of ids) {
        jobs.push({ st, key: id, kind: 't', q: query(pm, ...base(st), where(field, '==', id)) });
        jobs.push({ st, key: id, kind: 'r', q: query(pm, ...base(st), where(field, '==', id), reg) });
      }
    }
    const res = await pool(jobs, 24, async j => (await getCountFromServer(j.q)).data().count);
    jobs.forEach((j, i) => {
      const name = j.key === '*' ? '*' : this.journeyName.get(j.key)!;
      const cell = (this.srv[j.st][name] ||= { t: 0, r: 0 });
      cell[j.kind] += res[i];
    });
    // participants whose journey id is empty or unknown → NO_JOURNEY (remainder)
    for (const st of ['active', 'non active'] as const) {
      const tot = this.srv[st]['*'], named = Object.entries(this.srv[st]).filter(([k]) => k !== '*');
      this.srv[st][NO_JOURNEY] = { t: tot.t - named.reduce((s, [, v]) => s + v.t, 0), r: tot.r - named.reduce((s, [, v]) => s + v.r, 0) };
    }
    const names = new Set<string>([...this.journeyName.values(), NO_JOURNEY]);
    const tot = (n: string) => (this.srv.active[n]?.t || 0) + (this.srv['non active'][n]?.t || 0);
    this.journeys = [...names].filter(n => tot(n) > 0).sort((a, b) => tot(b) - tot(a) || a.localeCompare(b));
  }

  /** phone-app events in [E−30d, E) plus the live last 24 h */
  private async loadUsage(M: number, E: number, now: number) {
    const fc = collection(this.fs, 'FCM_token');
    const d = (t: number) => Timestamp.fromMillis(t);
    // loginlog is read through Firestore's REST API with a field list (operator 2026-12-23): the browser SDK can't
    // pick fields, and ~4 KB of each 5.5 KB row is deviceinfo the screen never uses (prod: ~69 MB → a few MB).
    // Phone rows only (device_os android/ios), filtered by the server. See loginRows().
    const [a, b, c, h] = await Promise.all([
      this.loginRows(M, E),
      getDocs(query(fc, where('last_modified', '>=', d(M)))),
      getDocs(query(fc, where('created', '>=', d(M)))),
      this.loginRows(now - DAY, null),
    ]);
    type Ev = { pid: string | null; uid: string | null; email: string; t: number; live?: boolean };
    const ev: Ev[] = [];
    a.forEach(v => { if (!isMobile(v)) return; const t = ms(v['date']); if (t != null) ev.push({ pid: v['profileid'] || null, uid: v['uid'] || null, email: low(v['email']), t }); });
    h.forEach(v => { if (!isMobile(v)) return; const t = ms(v['date']); if (t != null) ev.push({ pid: v['profileid'] || null, uid: v['uid'] || null, email: low(v['email']), t, live: true }); });
    const seen = new Set<string>();
    [...b.docs, ...c.docs].forEach(x => {
      if (seen.has(x.id)) return; seen.add(x.id);
      const v = x.data(); if (!isMobile(v)) return;
      const who = { pid: refId(v['profile_ref']), uid: v['uid'] || null, email: low(v['email']) };
      const lm = ms(v['last_modified']), cr = ms(v['created']);
      if (lm != null) ev.push({ ...who, t: lm });
      if (cr != null) ev.push({ ...who, t: cr });
    });
    return ev;
  }

  /**
   * Phone-app loginlog rows with date in [from, to) (to = null: no upper bound), read via the Firestore REST API
   * (runQuery) with a FIELD LIST — only profileid, uid, email, date, device_os and deviceinfo.userAgent travel.
   * Same security rules as the SDK: the request carries the signed-in user's Firebase ID token. Billed reads are
   * unchanged (1 per row); only the bytes drop. The range is cut into slices run in parallel to keep each
   * response small. Uses the loginlog (device_os ASC, date ASC) index. Emulator builds hit the emulator host.
   */
  private async loginRows(from: number, to: number | null): Promise<DocumentData[]> {
    const user = this.auth.currentUser;
    if (!user) throw new Error('Sign-in required to read login rows.');
    const token = await user.getIdToken();
    const emu = (environment as any).useEmulators && (environment as any).emulators?.firestore;
    const base = emu ? `http://${emu.host}:${emu.port}` : 'https://firestore.googleapis.com';
    const url = `${base}/v1/projects/${this.fs.app.options.projectId}/databases/(default)/documents:runQuery`;
    const f = (field: string, op: string, value: unknown) => ({ fieldFilter: { field: { fieldPath: field }, op, value } });
    const ts = (t: number) => ({ timestampValue: new Date(t).toISOString() });
    const end = to ?? Date.now() + DAY;
    const n = Math.max(1, Math.min(8, Math.ceil((end - from) / (4 * DAY))));
    const cuts = Array.from({ length: n + 1 }, (_, i) => (i === n ? end : from + Math.round(((end - from) * i) / n)));
    const slices = await Promise.all(cuts.slice(0, -1).map(async (lo, i) => {
      const filters = [f('device_os', 'IN', { arrayValue: { values: [{ stringValue: 'android' }, { stringValue: 'ios' }] } }), f('date', 'GREATER_THAN_OR_EQUAL', ts(lo))];
      if (i < n - 1 || to !== null) filters.push(f('date', 'LESS_THAN', ts(cuts[i + 1])));
      const body = {
        structuredQuery: {
          from: [{ collectionId: 'loginlog' }],
          select: { fields: ['profileid', 'uid', 'email', 'date', 'device_os', 'deviceinfo.userAgent'].map(fieldPath => ({ fieldPath })) },
          where: { compositeFilter: { op: 'AND', filters } },
        },
      };
      const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json();
      if (!res.ok) throw new Error(`loginlog read failed: ${(Array.isArray(out) ? out[0] : out)?.error?.message || res.status}`);
      return (out as any[]).filter(r => r.document).map(r => decode(r.document.fields || {}));
    }));
    return slices.flat();
  }

  /** load only the participant records the events point to, then place each person in one group */
  private async buildUsers(ev: { pid: string | null; uid: string | null; email: string; t: number; live?: boolean }[], S: number, E: number, M: number, now: number) {
    const pm = collection(this.fs, PM);
    const docs = new Map<string, QueryDocumentSnapshot<DocumentData>>();
    const byUid = new Map<string, string>(), byEmail = new Map<string, string>();
    const keep = (d: QueryDocumentSnapshot<DocumentData>) => {
      docs.set(d.id, d);
      const u = refId(d.get('firebaseuserref')); if (u) byUid.set(u, d.id);
      const e = low(d.get('email')); if (e) byEmail.set(e, d.id);
    };
    const pids = [...new Set(ev.map(e => e.pid).filter(Boolean) as string[])];
    for (const g of chunk(pids, 30)) (await getDocs(query(pm, where(documentId(), 'in', g)))).docs.forEach(keep);
    const uids = [...new Set(ev.filter(e => (!e.pid || !docs.has(e.pid)) && e.uid).map(e => e.uid!))].filter(u => !byUid.has(u));
    for (const g of chunk(uids, 30)) (await getDocs(query(pm, where('firebaseuserref', 'in', g.map(u => doc(this.fs, 'user_data', u)))))).docs.forEach(keep);
    const emails = [...new Set(ev.filter(e => (!e.pid || !docs.has(e.pid)) && !(e.uid && byUid.has(e.uid)) && e.email).map(e => e.email))].filter(m => !byEmail.has(m));
    for (const g of chunk(emails, 30)) (await getDocs(query(pm, where('email', 'in', g)))).docs.forEach(keep);

    const times = new Map<string, number[]>(), live = new Set<string>();
    for (const e of ev) {
      const id = (e.pid && docs.has(e.pid) && e.pid) || (e.uid && byUid.get(e.uid)) || (e.email && byEmail.get(e.email)) || null;
      if (!id) continue;
      if (e.t >= now - DAY) live.add(id);
      (times.get(id) || times.set(id, []).get(id)!).push(e.t);
    }
    this.users.clear(); this.h24.clear();
    for (const [id, ts] of times) {
      const d = docs.get(id)!;
      const st = d.get('customerstatus') as St;
      if (d.get('testuser') !== false || !(st === 'active' || st === 'non active' || st === 'discontinued')) continue;
      const inW = ts.some(t => t >= S && t < E), inM = ts.some(t => t >= M && t < E);
      const p = this.person(d, st);
      p.last = Math.max(...ts);
      if (inM) { p.g = inW ? 'used' : 'month'; this.users.set(id, p); }
      if (live.has(id) && (st !== 'discontinued' || inM)) { p.h24 = true; this.h24.set(id, p); }
    }
  }

  /** first-ever phone use in the week? one small query per weekly user (needs loginlog profileid+date index) */
  private async loadNewUsers(S: number) {
    const used = [...this.users.values()].filter(p => p.g === 'used');
    try {
      await pool(used, 16, async p => {
        // earlier login rows (oldest first, as the profileid+date index stores them); new = none of them is a phone-app row
        const earlier = await getDocs(query(collection(this.fs, 'loginlog'), where('profileid', '==', p.id), where('date', '<', Timestamp.fromMillis(S)), limit(60)));
        p.isNew = !earlier.docs.some(d => isMobile(d.data()));
      });
      this.newState.set('ok');
    } catch (e: any) {
      console.warn('New users not available:', e?.code || e);
      used.forEach(p => delete p.isNew);
      this.newState.set('na');
    }
  }

  person(d: QueryDocumentSnapshot<DocumentData>, st: St): LP {
    const v = d.data();
    const rem = Array.isArray(v['remarks']) ? v['remarks'] : [];
    return {
      id: d.id, n: v['name'] || [v['firstname'], v['lastname']].filter(Boolean).join(' ') || '(no name)',
      email: v['email'] || '', phone: [v['countrycode'] || v['countryCode'], v['phonenumber']].filter(Boolean).join(' '),
      st, s: ST_LABEL[st], j: this.journeyOf(v, st), reg: v['firebaseuserref'] != null,
      remarks: rem.map((r: any) => ({ date: ms(r?.date) != null ? new Date(ms(r.date)!) : null, note: String(r?.note ?? ''), givenby: String(r?.givenby ?? '') }))
        .sort((a: Remark, b: Remark) => (b.date?.getTime() || 0) - (a.date?.getTime() || 0)),
      g: v['firebaseuserref'] != null ? 'silent' : 'noapp', last: null,
    };
  }

  // ------------------------------------------------------------------ counts (sync, from loaded state)
  private srvGet(st: 'active' | 'non active', j: string) { return this.srv[st][j || '*'] || { t: 0, r: 0 }; }
  private users_(j: string, s: string, f: (p: LP) => boolean) { let n = 0; for (const p of this.users.values()) if ((!j || p.j === j) && (!s || p.s === s) && f(p)) n++; return n; }

  /** l = list key; j = journey name ('' all); s = status label ('' all); r = onboarding range ('' none) */
  count(l: string, j = '', s = '', r = ''): number {
    if (r) return this.list_(this.range?.r === r ? this.range.people : [], l, j, s).length;
    const sts = (['active', 'non active'] as const).filter(st => !s || ST_LABEL[st] === s);
    const T = sts.reduce((t, st) => t + this.srvGet(st, j).t, 0), R = sts.reduce((t, st) => t + this.srvGet(st, j).r, 0);
    const disc = !s || s === 'Discontinued' ? this.users_(j, 'Discontinued', () => true) : 0;
    const aNa = (p: LP) => p.st !== 'discontinued';
    const all = T + disc;
    const used = this.users_(j, s, p => p.g === 'used');
    const month = this.users_(j, s, p => p.g === 'month');
    const silent = Math.max(0, R - this.users_(j, s, p => aNa(p) && p.reg));
    const noapp = Math.max(0, T - R - this.users_(j, s, p => aNa(p) && !p.reg));
    switch (l) {
      case 'all': return all;
      case 'used': return used;
      case 'month': return month;
      case 'd30': return used + month;
      case 'silent': return silent;
      case 'noapp': return noapp;
      case 'not': return all - used;
      case 'app': return all - noapp;
      case 'h24': { let n = 0; for (const p of this.h24.values()) if ((!j || p.j === j) && (!s || p.s === s)) n++; return n; }
      case 'new': return this.users_(j, s, p => !!p.isNew);
      default: return 0;
    }
  }

  // ------------------------------------------------------------------ lists (people behind a number)
  private list_(src: LP[], l: string, j: string, s: string): LP[] {
    const t: Record<string, (p: LP) => boolean> = {
      all: () => true, used: p => p.g === 'used', month: p => p.g === 'month', d30: p => p.g === 'used' || p.g === 'month',
      silent: p => p.g === 'silent', noapp: p => p.g === 'noapp', not: p => p.g !== 'used', app: p => p.g !== 'noapp',
      h24: p => !!p.h24, new: p => !!p.isNew,
    };
    const f = t[l] || (() => false);
    return src.filter(p => (!j || p.j === j) && (!s || p.s === s) && f(p));
  }

  /** every active / non active participant once (≈ participants count reads), with this week's group */
  private allPeople(): Promise<LP[]> {
    return (this.all ||= (async () => {
      const pm = collection(this.fs, PM);
      const out: LP[] = [];
      for (const st of ['active', 'non active'] as const) {
        const snap = await getDocs(query(pm, where('customerstatus', '==', st), where('testuser', '==', false)));
        snap.docs.forEach(d => out.push(this.users.get(d.id) || this.h24.get(d.id) || this.person(d, st)));
      }
      for (const p of this.users.values()) if (p.st === 'discontinued') out.push(p);
      return out;
    })());
  }

  async list(l: string, j = '', s = '', r = ''): Promise<LP[]> {
    if (r) { await this.loadRange(r); return this.list_(this.range!.people, l, j, s); }
    if (['used', 'month', 'd30', 'new'].includes(l)) return this.list_([...this.users.values()], l, j, s);
    if (l === 'h24') return this.list_([...this.h24.values()], l, j, s);
    return this.list_(await this.allPeople(), l, j, s);
  }

  /** last phone-app open for people we have no recent event for (FCM_token by profile_ref, 30 per query) */
  async fillLastOpened(ps: LP[]): Promise<void> {
    const need = ps.filter(p => p.last == null && !(p as any)._looked);
    for (const g of chunk(need, 30)) {
      const snap = await getDocs(query(collection(this.fs, 'FCM_token'), where('profile_ref', 'in', g.map(p => doc(this.fs, 'profile_data', p.id)))));
      const best = new Map<string, number>();
      snap.docs.forEach(x => { const v = x.data(); if (!isMobile(v)) return; const id = refId(v['profile_ref']); const t = ms(v['last_modified']); if (id && t != null && t > (best.get(id) ?? -1)) best.set(id, t); });
      g.forEach(p => { (p as any)._looked = true; p.last = best.get(p.id) ?? null; });
    }
  }

  // ------------------------------------------------------------------ onboarding (box 10)
  /** r: '1' this month, '3'/'6'/'12' months, 'M<n>' one month n months back. Reads onboardings from the range start up to today. */
  async loadRange(r: string): Promise<void> {
    if (this.range?.r === r) return;
    const nowIst = new Date(Date.now() + IST);
    const monthStart = (back: number) => Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth() - back, 1) - IST;
    const one = r[0] === 'M', n = one ? +r.slice(1) : +r - 1;
    const start = monthStart(n), end = one ? monthStart(n - 1) : Infinity;
    const snap = await getDocs(query(collection(this.fs, 'participantjourneyproduct'), where('onboardedtime', '>=', Timestamp.fromMillis(start))));
    const latest = new Map<string, number>();
    snap.docs.forEach(x => {
      const v = x.data(); if (v['onboarded'] === false) return;
      const pid = refId(v['profileid']) || v['profileid']; const t = ms(v['onboardedtime']);
      if (pid && t != null && t > (latest.get(pid) ?? -1)) latest.set(pid, t);
    });
    const everyone = await this.allPeople();
    const people = everyone.filter(p => { const t = latest.get(p.id); return t != null && t >= start && t < end; });
    people.forEach(p => {
      p.ob = latest.get(p.id)!;
      const o = new Date(p.ob + IST);
      p.mo = (nowIst.getUTCFullYear() - o.getUTCFullYear()) * 12 + nowIst.getUTCMonth() - o.getUTCMonth();
    });
    this.range = { r, people };
    this.ver.update(v => v + 1);
  }

  /** latest onboarding for one person (drawer) */
  async onboardedOf(pid: string): Promise<number | null> {
    const snap = await getDocs(query(collection(this.fs, 'participantjourneyproduct'), where('profileid', '==', pid)));
    let best: number | null = null;
    snap.docs.forEach(x => { const v = x.data(); if (v['onboarded'] === false) return; const t = ms(v['onboardedtime']); if (t != null && (best == null || t > best)) best = t; });
    return best;
  }

  // ------------------------------------------------------------------ the ONE approved write
  /** Same shape as Participant Intelligence persistRemark: remarks arrayUnion {date, note, givenby}. */
  async addNote(pid: string, note: string, givenby: string): Promise<Remark> {
    const entry = { date: new Date(), note, givenby };
    await updateDoc(doc(this.fs, PM, pid), { remarks: arrayUnion(entry) });
    return entry;
  }

  statusKey(label: string): St | undefined { return LABEL_ST[label]; }
}

