// EiFlix KPI dashboard — the pure math (2026-12-07; plan specs/plans/2026-12-07-eiflix-kpi-dashboard.md).
//
// Every number on the screen is computed here from three plain row lists (sign-ups, watch sessions, app logins), so
// it can be unit-tested without a database. The component only reads the rows (eiflix-kpi.data.ts) and renders.
// Not a component (no hooks).
//
// Where a row "happened" (its surface):
//   · a sign-up — where the account was created: new_user_data.platform_name eiflixweb / eiflixandroid / eiflixios.
//   · a watch session — where it was played: content analytics.platform_name Eiflixweb → website, a TV value → TV,
//     eiflixapp → the phone. Android and iPhone BOTH record 'eiflixapp', so the phone comes from the watcher's latest
//     EiFlix app login (loginlog.device_os). No app login → 'unknown' ("device not known" on the card).

export type Surface = 'web' | 'android' | 'ios' | 'tv';
export type Bucket = Surface | 'unknown';
export const SURFACES: readonly Surface[] = ['web', 'android', 'ios', 'tv'];
export const SURFACE_LABEL: Record<Surface, string> = { web: 'Website', android: 'Android', ios: 'iPhone', tv: 'TV' };

export type PresetPeriod = 'today' | '7d' | '30d';
/** A custom range (2026-12-09): India calendar days, yyyy-MM-dd, both inclusive. */
export interface CustomPeriod { from: string; to: string; }
export type Period = PresetPeriod | CustomPeriod;
export const PERIOD_LABEL: Record<PresetPeriod, string> = { today: 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days' };
export const isCustom = (p: Period): p is CustomPeriod => typeof p === 'object' && p !== null;

export interface SignupRow { id: string; created: Date; surface: Surface | null; }
/** One play session (content analytics doc). `kind` is where it was played; the phone is resolved later. */
export interface WatchRow {
  profileid: string;
  videoid: string;
  videoname: string;
  seconds: number;     // totaltimespend — time actually played
  playhead: number;    // lastwatchedtime, parsed to seconds
  runtime: number;     // totalruntime, seconds
  kind: 'web' | 'app' | 'tv';
  at: Date;            // logdate
}
export interface LoginRow { profileid: string; at: Date; os: 'android' | 'ios' | null; }

export interface Range { start: Date; end: Date; }

const DAY = 86_400_000;
const IST_OFFSET = 330 * 60_000;

/** Midnight in India, `daysBack` calendar days before `now`'s India date. */
export function istMidnight(now: Date, daysBack = 0): Date {
  const shifted = new Date(now.getTime() + IST_OFFSET);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() - daysBack) - IST_OFFSET);
}

const presetBack = (p: PresetPeriod): number => (p === 'today' ? 0 : p === '7d' ? 6 : 29);

/**
 * Today = since midnight IST; Last 7 / 30 days = those calendar days, today included. Ends now.
 * A custom range starts at midnight IST of its first day; it ends now when its last day is today (like the presets),
 * else at the last millisecond of its last day.
 */
export function periodRange(period: Period, now: Date): Range {
  if (isCustom(period)) {
    const start = istDayStart(period.from);
    if (period.to >= istDay(now)) return { start, end: now };
    return { start, end: new Date(istDayStart(addDays(period.to, 1)).getTime() - 1) };
  }
  return { start: istMidnight(now, presetBack(period)), end: now };
}

/** The India calendar days a period covers, yyyy-MM-dd, both inclusive. */
export function periodDays(period: Period, now: Date): { from: string; to: string } {
  if (isCustom(period)) return { from: period.from, to: period.to };
  return { from: istDay(now, presetBack(period)), to: istDay(now) };
}

/** Midnight IST at the start of the India calendar day `day` (yyyy-MM-dd). */
export function istDayStart(day: string): Date {
  return new Date(Date.parse(`${day}T00:00:00Z`) - IST_OFFSET);
}

/** Whole days from `a` to `b` (yyyy-MM-dd): 0 for the same day. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
}

/** How far back each collection is read on open, so every preset can be computed from memory. */
export function readWindow(now: Date): { watchFrom: Date; signupFrom: Date } {
  const watchFrom = periodRange('30d', now).start;
  return { watchFrom, signupFrom: new Date(watchFrom.getTime() - 7 * DAY) };   // + the retention cohort's 7 days
}

/**
 * How far back each collection must be in memory for `period` (2026-12-09, custom range). The presets need exactly the
 * open-time window (readWindow), so they never read more. An older custom range needs: watches and app logins from its
 * first day, sign-ups from 7 days before it (the Day-7 retention cohort). It is also the floor the cards' watch and login
 * rows are cut at, so a preset's numbers never change because older days happen to be in memory.
 */
export function readNeeds(period: Period, now: Date): { signups: Date; watches: Date; logins: Date } {
  const base = readWindow(now);
  const start = periodRange(period, now).start;
  const watches = start.getTime() < base.watchFrom.getTime() ? start : base.watchFrom;
  const cohort = new Date(start.getTime() - 7 * DAY);
  return { signups: cohort.getTime() < base.signupFrom.getTime() ? cohort : base.signupFrom, watches, logins: watches };
}

/**
 * The span [from, to) of each collection a period's cards use (review fix 2026-12-09), so an old custom range reads only
 * its own days. From: readNeeds. To — sign-ups: the period's end (the cohort ends 7 days before it); watches: 7 days after
 * the period's end (Day-7 retention: the cohort's last sign-up can come back until 14 days after it, i.e. 7 days after
 * the period; first video's 24 h lies inside that); app logins: up to now, because a watcher's phone is their LATEST app
 * sign-in. `openEnd` stands for "up to now and beyond".
 */
export function readSpans(period: Period, now: Date, openEnd: Date): Record<'signups' | 'watches' | 'logins' | 'paid' | 'payments', { from: Date; to: Date }> {
  const need = readNeeds(period, now);
  const end = periodRange(period, now).end.getTime() + 1;
  return {
    signups: { from: need.signups, to: new Date(end) },
    watches: { from: need.watches, to: new Date(end + 7 * DAY) },
    logins: { from: need.logins, to: openEnd },
    // moves to paid and Master Class payments: the period's own days (the open-time read covers the presets')
    paid: { from: need.watches, to: new Date(end) },
    payments: { from: need.watches, to: new Date(end) },
  };
}

// ─────────────────────────── field parsing ───────────────────────────

const lower = (v: unknown): string => (v ?? '').toString().trim().toLowerCase();

/** new_user_data.platform_name → where the account was created. */
export function signupSurface(raw: unknown): Surface | null {
  const s = lower(raw);
  if (!s) return null;
  if (s === 'eiflixweb') return 'web';
  if (s === 'eiflixandroid') return 'android';
  if (s === 'eiflixios' || s === 'eiflixiphone') return 'ios';
  if (/\btv\b/.test(s) || s.endsWith('tv')) return 'tv';
  return null;
}

/** content analytics.platform_name → website / phone app / TV, or null for a non-EiFlix row (Breakthroughs, …). */
export function watchKind(raw: unknown): WatchRow['kind'] | null {
  const s = lower(raw);
  if (s === 'eiflixweb') return 'web';
  if (s === 'eiflixapp') return 'app';
  if (/\btv\b/.test(s) || s === 'eiflixtv' || s === 'androidtv') return 'tv';
  return null;
}

/** loginlog.device_os ("Android 13", "iOS 17.2", "iPadOS", …) → the phone. */
export function phoneOs(raw: unknown): 'android' | 'ios' | null {
  const s = lower(raw);
  if (!s) return null;
  if (s.includes('android')) return 'android';
  if (s.includes('ios') || s.includes('iphone') || s.includes('ipad')) return 'ios';
  return null;
}

/** lastwatchedtime: a Dart Duration string ("0:12:34.567000") or a number of seconds → seconds. */
export function parsePlayhead(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : 0;
  const m = /^\s*(\d+):(\d{1,2}):(\d{1,2})(?:\.(\d+))?\s*$/.exec((v ?? '').toString());
  if (!m) return 0;
  const frac = m[4] ? Number('0.' + m[4]) : 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
}

// ─────────────────────────── shared helpers ───────────────────────────

export const within = (d: Date, r: Range): boolean => d.getTime() >= r.start.getTime() && d.getTime() <= r.end.getTime();

/** profileid → the phone of their latest EiFlix app login that names one. */
export function phoneByProfile(logins: readonly LoginRow[]): Map<string, 'android' | 'ios'> {
  const latest = new Map<string, { at: number; os: 'android' | 'ios' }>();
  for (const l of logins) {
    if (!l.profileid || !l.os) continue;
    const prev = latest.get(l.profileid);
    if (!prev || l.at.getTime() > prev.at) latest.set(l.profileid, { at: l.at.getTime(), os: l.os });
  }
  const out = new Map<string, 'android' | 'ios'>();
  latest.forEach((v, k) => out.set(k, v.os));
  return out;
}

export function sessionBucket(row: WatchRow, phones: ReadonlyMap<string, 'android' | 'ios'>): Bucket {
  if (row.kind === 'web') return 'web';
  if (row.kind === 'tv') return 'tv';
  return phones.get(row.profileid) ?? 'unknown';
}

export const pct = (num: number, den: number): number | null => (den > 0 ? (num / den) * 100 : null);

type ByBucket<T> = Record<Bucket, T>;
function byBucket<T>(make: () => T): ByBucket<T> {
  return { web: make(), android: make(), ios: make(), tv: make(), unknown: make() };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// ─────────────────────────── KPI 2 — sign-ups ───────────────────────────

export interface CountKpi { total: number; by: ByBucket<number>; }

export function signupsKpi(signups: readonly SignupRow[], r: Range): CountKpi {
  const by = byBucket(() => 0);
  let total = 0;
  for (const s of signups) {
    if (!within(s.created, r)) continue;
    total++;
    by[s.surface ?? 'unknown']++;
  }
  return { total, by };
}

// ─────────────────────────── KPI 3 — first video within 24 h ───────────────────────────

export interface RateKpi { num: number; den: number; pct: number | null; by: ByBucket<{ num: number; den: number; pct: number | null }>; }

function rate(byCounts: ByBucket<{ num: number; den: number }>, num: number, den: number): RateKpi {
  const by = byBucket(() => ({ num: 0, den: 0, pct: null as number | null }));
  (Object.keys(byCounts) as Bucket[]).forEach(k => {
    by[k] = { ...byCounts[k], pct: pct(byCounts[k].num, byCounts[k].den) };
  });
  return { num, den, pct: pct(num, den), by };
}

/** A phone clock can run a little behind the server's sign-up time: allow 5 minutes before it. */
const CLOCK_SLACK = 5 * 60_000;

function watchesByProfile(watches: readonly WatchRow[]): Map<string, WatchRow[]> {
  const m = new Map<string, WatchRow[]>();
  for (const w of watches) {
    if (!w.profileid || w.seconds <= 0) continue;
    const list = m.get(w.profileid);
    if (list) list.push(w); else m.set(w.profileid, [w]);
  }
  return m;
}

/** Of the people who signed up in the period: who watched a video within 24 h of signing up. Split by sign-up surface. */
export function firstVideoKpi(signups: readonly SignupRow[], watches: readonly WatchRow[], r: Range): RateKpi {
  const byProfile = watchesByProfile(watches);
  const counts = byBucket(() => ({ num: 0, den: 0 }));
  let num = 0, den = 0;
  for (const s of signups) {
    if (!within(s.created, r)) continue;
    const from = s.created.getTime() - CLOCK_SLACK, to = s.created.getTime() + DAY;
    const hit = (byProfile.get(s.id) || []).some(w => w.at.getTime() >= from && w.at.getTime() <= to);
    const b = counts[s.surface ?? 'unknown'];
    den++; b.den++;
    if (hit) { num++; b.num++; }
  }
  return rate(counts, num, den);
}

// ─────────────────────────── KPI 4 — avg watch time per active user ───────────────────────────

export interface WatchKpi {
  avgSeconds: number | null;
  users: number;
  seconds: number;
  by: ByBucket<{ avgSeconds: number | null; users: number; seconds: number }>;
}

/** Time played in the period ÷ the people who watched at least one video in it (rows without a person are left out). */
export function avgWatchKpi(watches: readonly WatchRow[], phones: ReadonlyMap<string, 'android' | 'ios'>, r: Range): WatchKpi {
  const all = new Set<string>();
  let seconds = 0;
  const people = byBucket(() => new Set<string>());
  const secs = byBucket(() => 0);
  for (const w of watches) {
    if (!w.profileid || w.seconds <= 0 || !within(w.at, r)) continue;
    const b = sessionBucket(w, phones);
    all.add(w.profileid); seconds += w.seconds;
    people[b].add(w.profileid); secs[b] += w.seconds;
  }
  const by = byBucket(() => ({ avgSeconds: null as number | null, users: 0, seconds: 0 }));
  (Object.keys(by) as Bucket[]).forEach(k => {
    const n = people[k].size;
    by[k] = { users: n, seconds: secs[k], avgSeconds: n ? secs[k] / n : null };
  });
  return { avgSeconds: all.size ? seconds / all.size : null, users: all.size, seconds, by };
}

// ─────────────────────────── KPI 5 — video completion ───────────────────────────

export const FINISHED_AT = 0.9;

/** `average` / `median`: how far into the video a play got, in % (2026-12-16: the average, as marketing's page shows it). */
export interface CompletionKpi extends RateKpi { median: number | null; average: number | null; }

/** A play = a session that played something of a video with a known length. Finished = reached 90% of it. */
export function completionKpi(watches: readonly WatchRow[], phones: ReadonlyMap<string, 'android' | 'ios'>, r: Range): CompletionKpi {
  const counts = byBucket(() => ({ num: 0, den: 0 }));
  const ratios: number[] = [];
  let num = 0, den = 0;
  for (const w of watches) {
    if (w.seconds <= 0 || w.runtime <= 0 || !within(w.at, r)) continue;
    const ratio = Math.min(1, w.playhead / w.runtime);
    const done = ratio >= FINISHED_AT;
    const b = counts[sessionBucket(w, phones)];
    ratios.push(ratio);
    den++; b.den++;
    if (done) { num++; b.num++; }
  }
  const m = median(ratios);
  return { ...rate(counts, num, den), median: m === null ? null : m * 100, average: pct(ratios.reduce((a, x) => a + x, 0), den) };
}

// ─────────────────────────── KPI 6 — top videos ───────────────────────────

export interface VideoRow {
  videoid: string;
  name: string;
  seconds: number;
  bySeconds: ByBucket<number>;
  viewers: number;
  plays: number;
  completion: number | null;   // % of plays (with a known length) that reached 90%
  length: number | null;       // the video's length in seconds (the plays' median, so one odd play can't change it)
}
export const TOP_LIMIT = 10;
/** Ranked by completion, a video needs this many plays — one play at 100% is not a top video. */
export const MIN_PLAYS_FOR_COMPLETION = 5;

export function topVideos(
  watches: readonly WatchRow[], phones: ReadonlyMap<string, 'android' | 'ios'>, r: Range,
  rankBy: 'watch' | 'completion', limit = TOP_LIMIT,
): VideoRow[] {
  const groups = new Map<string, { name: string; nameAt: number; seconds: number; by: ByBucket<number>; viewers: Set<string>; plays: number; lengths: number[]; finished: number }>();
  for (const w of watches) {
    if (w.seconds <= 0 || !within(w.at, r)) continue;
    const key = w.videoid || (w.videoname ? 'name:' + w.videoname : '');
    if (!key) continue;
    let g = groups.get(key);
    if (!g) { g = { name: '', nameAt: -1, seconds: 0, by: byBucket(() => 0), viewers: new Set(), plays: 0, lengths: [], finished: 0 }; groups.set(key, g); }
    if (w.videoname && w.at.getTime() > g.nameAt) { g.name = w.videoname; g.nameAt = w.at.getTime(); }
    g.seconds += w.seconds;
    g.by[sessionBucket(w, phones)] += w.seconds;
    if (w.profileid) g.viewers.add(w.profileid);
    g.plays++;
    if (w.runtime > 0) { g.lengths.push(w.runtime); if (w.playhead / w.runtime >= FINISHED_AT) g.finished++; }
  }
  const rows: VideoRow[] = [];
  groups.forEach((g, key) => rows.push({
    videoid: key.startsWith('name:') ? '' : key,
    name: g.name || 'Untitled video',
    seconds: g.seconds,
    bySeconds: g.by,
    viewers: g.viewers.size,
    plays: g.plays,
    completion: pct(g.finished, g.lengths.length),
    length: median(g.lengths),
  }));
  if (rankBy === 'completion') {
    return rows
      .filter(v => v.plays >= MIN_PLAYS_FOR_COMPLETION && v.completion !== null)
      .sort((a, b) => (b.completion! - a.completion!) || (b.seconds - a.seconds))
      .slice(0, limit);
  }
  return rows.sort((a, b) => (b.seconds - a.seconds) || (b.plays - a.plays)).slice(0, limit);
}

// ─────────────────────────── KPI 8 — Day-7 retention ───────────────────────────

/**
 * Cohort: the people who signed up 7 days before the period (the period shifted back a week). Retained: watched a
 * video again 7–13 days after signing up (only what has happened by now counts). Split by sign-up surface.
 */
export function retentionKpi(signups: readonly SignupRow[], watches: readonly WatchRow[], r: Range): RateKpi & { cohort: Range } {
  const cohort: Range = { start: new Date(r.start.getTime() - 7 * DAY), end: new Date(r.end.getTime() - 7 * DAY) };
  const byProfile = watchesByProfile(watches);
  const counts = byBucket(() => ({ num: 0, den: 0 }));
  let num = 0, den = 0;
  for (const s of signups) {
    if (!within(s.created, cohort)) continue;
    const from = s.created.getTime() + 7 * DAY, to = s.created.getTime() + 14 * DAY;
    const back = (byProfile.get(s.id) || []).some(w => w.at.getTime() >= from && w.at.getTime() < to);
    const b = counts[s.surface ?? 'unknown'];
    den++; b.den++;
    if (back) { num++; b.num++; }
  }
  return { ...rate(counts, num, den), cohort };
}

/**
 * The period is today alone (the preset, or a custom range of just today). Its retention cohort signed up 7 days ago and
 * has only just reached day 7, so the card says "n/a" instead of a misleading near-0% (operator 2026-12-16).
 */
export function isTodayOnly(period: Period, now: Date): boolean {
  return periodDays(period, now).from === istDay(now);
}

// ─────────────────────────── Free → Paid conversion, Master Class purchases ───────────────────────────
//
// Both come from the EiFlix operations dashboard (operator 2026-12-16): its "New Users to Paid" card (new users marked as
// moved to an existing profile, placed on the day they were moved) and its "Master Class Purchase" card (captured payments,
// placed on the payment day). Same rows, same rules, so the same days always give the same numbers on both screens.

/** A new user who moved to paid: when, and where they had signed up. */
export interface PaidRow { at: Date; surface: Surface | null; }
/** `pct` = moved to paid in the period ÷ signed up in the period, as marketing's page counts it. Two counts, not the same people. */
export interface PaidKpi { paid: number; signups: number; pct: number | null; by: ByBucket<number>; }

export function paidKpi(paid: readonly PaidRow[], signups: readonly SignupRow[], r: Range): PaidKpi {
  const by = byBucket(() => 0);
  let n = 0;
  for (const p of paid) {
    if (!within(p.at, r)) continue;
    n++;
    by[p.surface ?? 'unknown']++;
  }
  const joined = signupsKpi(signups, r).total;
  return { paid: n, signups: joined, pct: pct(n, joined), by };
}

/** One captured Master Class payment. */
export interface PaymentRow { at: Date; rupees: number; profileid: string; }
export interface MasterclassKpi { purchases: number; rupees: number; buyers: number; }

export function masterclassKpi(payments: readonly PaymentRow[], r: Range): MasterclassKpi {
  const inside = payments.filter(p => within(p.at, r));
  return {
    purchases: inside.length,
    rupees: inside.reduce((a, p) => a + p.rupees, 0),
    buyers: new Set(inside.filter(p => p.profileid).map(p => p.profileid)).size,
  };
}

// ─────────────────────────── KPI 1: installs (store reports) ───────────────────────────
//
// eiflixinstalls/{yyyy-MM-dd} is written once a day by the cloud function eiflixStoreInstalls (2026-12-08) from the
// official Play Console and App Store Connect reports. Installs = Android new users (Play "Daily User Installs") +
// iPhone first-time downloads; Android TV is its own number and is NOT in the total (operator 2026-12-08).
// The stores report late (Play ~4 days, Apple ~1 day), so a period of N days is the N days ending on the latest day
// BOTH stores have reported — never days that are still missing a store.

/** One eiflixinstalls day; a store is null when it has not reported that day yet. */
export interface InstallDay { date: string; android: number | null; ios: number | null; tv: number | null; }
export interface InstallsKpi { from: string; through: string; total: number; android: number; ios: number; tv: number; }

/** India's calendar date, `daysBack` days before `now`, as yyyy-MM-dd. */
export function istDay(now: Date, daysBack = 0): string {
  return new Date(istMidnight(now, daysBack).getTime() + IST_OFFSET).toISOString().slice(0, 10);
}

/** `day` (yyyy-MM-dd) moved by `n` calendar days. */
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}

/**
 * The installs window. A preset: its number of days, ending on the latest day both stores have reported (before today).
 * A custom range keeps its own start and stops at that day (operator 2026-12-09: 9 Sep – 9 Dec shows 9 Sep – 4 Dec,
 * not 4 Sep – 4 Dec); one that ends on or before it is used exactly.
 * Null: no day is reported by both stores yet, or a custom range lies wholly after the latest reported day.
 */
export function installsWindow(days: readonly InstallDay[], period: Period, now: Date): { from: string; through: string } | null {
  const today = istDay(now);
  const complete = days.filter(d => d.date < today && d.android !== null && d.ios !== null).map(d => d.date).sort();
  if (!complete.length) return null;
  const latest = complete[complete.length - 1];
  const chosen = periodDays(period, now);
  if (isCustom(period)) {
    const through = chosen.to <= latest ? chosen.to : latest;
    return chosen.from <= through ? { from: chosen.from, through } : null;
  }
  return { from: addDays(latest, -daysBetween(chosen.from, chosen.to)), through: latest };
}

/** The first eiflixinstalls day `period` needs in memory (null until the stores' latest day is known). */
export function installsNeed(days: readonly InstallDay[], period: Period, now: Date): string | null {
  return installsWindow(days, period, now)?.from ?? null;
}

/** The installs window's days, one entry per calendar day (a missing day or store is 0), oldest first. */
export function installsDaily(days: readonly InstallDay[], w: { from: string; through: string }): Array<{ date: string; android: number; ios: number }> {
  const byDate = new Map(days.map(d => [d.date, d] as const));
  const out: Array<{ date: string; android: number; ios: number }> = [];
  for (let d = w.from, i = 0; d <= w.through && i < 400; d = addDays(d, 1), i++) {
    const x = byDate.get(d);
    out.push({ date: d, android: x?.android ?? 0, ios: x?.ios ?? 0 });
  }
  return out;
}

/** The period's number of days, ending on the latest day both stores have reported (before today). Null: none yet. */
export function installsKpi(days: readonly InstallDay[], period: Period, now: Date): InstallsKpi | null {
  const w = installsWindow(days, period, now);
  if (!w) return null;
  const { from, through } = w;
  const k: InstallsKpi = { from, through, total: 0, android: 0, ios: 0, tv: 0 };
  for (const d of days) {
    if (d.date < from || d.date > through) continue;
    k.android += d.android ?? 0;
    k.ios += d.ios ?? 0;
    k.tv += d.tv ?? 0;
  }
  k.total = k.android + k.ios;
  return k;
}

// The two lines under the Installs number (operator 2026-12-16, from marketing's page): the change against the days
// before, and how many of the installs became accounts.

export interface InstallsSpan { from: string; through: string; }

/** The same number of days, right before the installs window. */
export function installsPrevious(w: InstallsSpan): InstallsSpan & { days: number } {
  const days = daysBetween(w.from, w.through) + 1;
  return { from: addDays(w.from, -days), through: addDays(w.from, -1), days };
}

/** Android + iPhone over the span, or null when any of its days lacks a store (half a day is not a fair comparison). */
function wholeTotal(byDate: ReadonlyMap<string, InstallDay>, w: InstallsSpan): number | null {
  let total = 0;
  for (let d = w.from, i = 0; d <= w.through && i < 400; d = addDays(d, 1), i++) {
    const x = byDate.get(d);
    if (!x || x.android === null || x.ios === null) return null;
    total += x.android + x.ios;
  }
  return total;
}

/**
 * The window's installs against the same number of days before it, in %. Null when a store has not reported one of those
 * days (in either span), or when the earlier days had no installs (there is no % of zero).
 */
export function installsChange(days: readonly InstallDay[], w: InstallsSpan): { pct: number; days: number } | null {
  const byDate = new Map(days.map(d => [d.date, d] as const));
  const prev = installsPrevious(w);
  const now = wholeTotal(byDate, w), before = wholeTotal(byDate, prev);
  if (now === null || !before) return null;
  return { pct: ((now - before) / before) * 100, days: prev.days };
}

/**
 * Accounts created in the Android and iPhone apps on the installs window's days ÷ those installs. Website and TV sign-ups
 * are left out: the website has no install and TV is not in the total. Two counts, not the same people, so it can pass
 * 100%. Null without installs.
 */
export function installsSignupRate(signups: readonly SignupRow[], k: InstallsSpan & { total: number }): { signups: number; pct: number } | null {
  if (k.total <= 0) return null;
  const start = istDayStart(k.from).getTime(), end = istDayStart(addDays(k.through, 1)).getTime();
  const n = signups.filter(s => (s.surface === 'android' || s.surface === 'ios') && s.created.getTime() >= start && s.created.getTime() < end).length;
  return { signups: n, pct: (n / k.total) * 100 };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "3 Dec" · "27 Nov – 3 Dec" · "29 Dec 2026 – 4 Jan 2027" (the year only when it changes). */
export function formatDayRange(from: string, through: string): string {
  const fmt = (d: string, year: boolean) => `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}${year ? ' ' + d.slice(0, 4) : ''}`;
  if (from === through) return fmt(through, false);
  const years = from.slice(0, 4) !== through.slice(0, 4);
  return `${fmt(from, years)} – ${fmt(through, years)}`;
}

/** "9 Sep 2026". */
export function formatDayLong(day: string): string {
  return `${+day.slice(8, 10)} ${MONTHS[+day.slice(5, 7) - 1]} ${day.slice(0, 4)}`;
}

/** The header's date line: "3 Dec – 9 Dec 2026" · "9 Dec 2026" · "29 Dec 2026 – 4 Jan 2027". */
export function formatRangeTitle(from: string, to: string): string {
  if (from === to) return formatDayLong(to);
  if (from.slice(0, 4) !== to.slice(0, 4)) return formatDayRange(from, to);
  return `${formatDayRange(from, to)} ${to.slice(0, 4)}`;
}

// ─────────────────────────── display ───────────────────────────

export function formatCount(n: number): string { return Math.round(n).toLocaleString('en-IN'); }

/** One decimal, dropped when it is .0: 10.4% · 37% · 9.4%. */
export function formatPct(p: number | null): string {
  if (p === null) return '—';
  return p.toFixed(1).replace(/\.0$/, '') + '%';
}

/** Seconds → "62 min" under 10 hours (minutes rounded, as the approved mockup reads), "10 h 30 min" from there. */
export function formatMinutes(seconds: number | null): string {
  if (seconds === null) return '—';
  const min = Math.round(seconds / 60);
  if (min < 600) return `${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Seconds → hours for the Top videos table ("212 h", "45 min" under an hour). */
export function formatHours(seconds: number): string {
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  return `${formatCount(seconds / 3600)} h`;
}

/** A video's length: "45 sec" · "12 min" · "1 h 5 min". */
export function formatLength(seconds: number): string {
  if (seconds < 59.5) return `${Math.round(seconds)} sec`;
  const min = Math.round(seconds / 60), h = Math.floor(min / 60), m = min % 60;
  return !h ? `${min} min` : m ? `${h} h ${m} min` : `${h} h`;
}

/** A change in %: its direction as shown (a change that rounds to 0 is 'same') and the text, "+12.1%" · "−8%". */
export function formatChange(p: number): { dir: 'up' | 'down' | 'same'; text: string } {
  const r = Math.round(p * 10) / 10;
  if (!r) return { dir: 'same', text: 'No change' };
  return { dir: r > 0 ? 'up' : 'down', text: `${r > 0 ? '+' : '−'}${formatPct(Math.abs(r))}` };
}
