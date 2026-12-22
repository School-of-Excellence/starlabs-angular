/**
 * /workshops — the pure rules (filters 2026-10-15 → 2026-12-01; redesign 2026-12-01).
 *
 * No Firestore here: everything the list, the at-a-glance cards, "Needs attention" and the Live now cards decide is
 * a function of the workshop documents and "now", so it is unit-tested without a database.
 */

export type WorkshopStatusFilter = 'all' | 'active' | 'inactive' | 'completed' | 'testmode';
export type WorkshopTypeFilter = 'all' | 'Workshop' | 'CP Workshop' | 'Evergreen Workshop';
/** The at-a-glance cards and "Needs attention" pick one of these instead of a status. */
export type WorkshopFocus = 'running' | 'soon' | 'ended';

const DAY = 24 * 60 * 60 * 1000;
/** "Starting soon" looks this far ahead. */
export const SOON_DAYS = 14;
/** "Completed … in the last N days" on the Completed card. */
export const RECENT_DAYS = 30;

/** Root `workshoptype` (v2) wins; legacy documents fall back to the Settings flags. */
export function workshopTypeLabel(w: any): Exclude<WorkshopTypeFilter, 'all'> {
  switch (w?.workshoptype) {
    case 'evergreenworkshop': return 'Evergreen Workshop';
    case 'cpworkshop': return 'CP Workshop';
    case 'liveworkshop': return 'Workshop';
  }
  return w?.evergreenWorkshop ? 'Evergreen Workshop' : (w?.categorybased ? 'CP Workshop' : 'Workshop');
}

/** Live anywhere: the app switch, the web switch or the EiFlix mobile switch. */
export function isLiveAnywhere(w: any): boolean {
  return w?.active === true || w?.webactive === true || w?.eiflixmobileactive === true;
}

/** What the Active filter and the green Active tag both mean: live anywhere and not completed. */
export function isActiveWorkshop(w: any): boolean {
  return w?.workshopcompleted !== true && isLiveAnywhere(w);
}

/** Test mode is on (Settings → Mode & visibility): only the listed test viewers see the workshop. */
export function isTestModeWorkshop(w: any): boolean {
  return w?.testmode === true;
}

export function isCompletedWorkshop(w: any): boolean {
  return w?.workshopcompleted === true;
}

export function isEvergreenWorkshop(w: any): boolean {
  return workshopTypeLabel(w) === 'Evergreen Workshop';
}

// ───────── dates ─────────

/** A Firestore Timestamp, {seconds}, Date, ISO string or 'yyyy-mm-dd' (local midnight) → epoch ms, else null. */
export function toMs(v: any): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v?.toDate === 'function') { const d = v.toDate(); return isNaN(d?.getTime?.()) ? null : d.getTime(); }
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'object' && typeof v.seconds === 'number') return v.seconds * 1000 + Math.floor((Number(v.nanoseconds) || 0) / 1e6);
  if (typeof v === 'string') {
    const s = v.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); }
    const t = Date.parse(s);
    return isNaN(t) ? null : t;
  }
  return null;
}

function startOfDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Calendar days from a to b (local days, not 24h blocks). */
export function calendarDays(a: number, b: number): number {
  return Math.round((startOfDay(b) - startOfDay(a)) / DAY);
}

export function workshopStartMs(w: any): number | null {
  return toMs(w?.detailpage?.workshopStartDate);
}

/** The planned end; one saved with no time (local midnight) means the whole of that day. */
export function workshopEndMs(w: any): number | null {
  const e = toMs(w?.detailpage?.workshopEndDate);
  if (e === null) return null;
  const d = new Date(e);
  if (d.getHours() || d.getMinutes() || d.getSeconds() || d.getMilliseconds()) return e;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
}

/** Between its start and end right now (dated, not completed, not evergreen). */
export function isRunningToday(w: any, now: number): boolean {
  if (isCompletedWorkshop(w) || isEvergreenWorkshop(w)) return false;
  const s = workshopStartMs(w), e = workshopEndMs(w);
  return s !== null && e !== null && s <= now && now <= e;
}

/** Starts within the next SOON_DAYS days (dated, not completed, not evergreen). */
export function isStartingSoon(w: any, now: number, days = SOON_DAYS): boolean {
  if (isCompletedWorkshop(w) || isEvergreenWorkshop(w)) return false;
  const s = workshopStartMs(w);
  return s !== null && s > now && s <= now + days * DAY;
}

/** Its end date has passed but nobody marked it completed (evergreen workshops never "end"). */
export function isEndedNotCompleted(w: any, now: number): boolean {
  if (isCompletedWorkshop(w) || isEvergreenWorkshop(w)) return false;
  const e = workshopEndMs(w);
  return e !== null && e < now;
}

/** Live for learners but still in test mode — so nobody outside the test list can find it. */
export function isLiveInTestMode(w: any): boolean {
  return isActiveWorkshop(w) && isTestModeWorkshop(w);
}

/**
 * Needs attention → "Ended, not marked completed": ended and not completed, and NOT a test workshop (test mode on) —
 * operator 2026-12-01: test workshops are left out of Needs attention altogether.
 */
export function needsCloseout(w: any, now: number): boolean {
  return isEndedNotCompleted(w, now) && !isTestModeWorkshop(w);
}

export function completedWithin(w: any, now: number, days = RECENT_DAYS): boolean {
  if (!isCompletedWorkshop(w)) return false;
  const at = toMs(w?.workshopcompletedat);
  return at !== null && at >= now - days * DAY && at <= now;
}

export function matchesFocus(w: any, focus: WorkshopFocus, now: number): boolean {
  switch (focus) {
    case 'running': return isRunningToday(w, now);
    case 'soon': return isStartingSoon(w, now);
    case 'ended': return needsCloseout(w, now);
  }
}

export const FOCUS_LABEL: Record<WorkshopFocus, string> = {
  running: 'Running today',
  soon: `Starting in the next ${SOON_DAYS} days`,
  ended: 'Ended, not marked completed',
};

/** Every word typed must appear in the title, any case, any order. */
export function matchesSearch(w: any, query: string | null | undefined): boolean {
  const terms = (query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const title = (w?.detailpage?.title ?? '').toString().toLowerCase();
  return terms.every(t => title.includes(t));
}

export interface WorkshopListOptions {
  /** Overrides the status filter when set. */
  focus?: WorkshopFocus | null;
  query?: string | null;
  now?: number;
}

/**
 * Status (or a focus), type and search. A completed workshop is neither active nor inactive. Test mode
 * (2026-12-01) keeps only workshops in test mode, whatever their live or completed state.
 */
export function filterWorkshops(list: any[], status: WorkshopStatusFilter, type: WorkshopTypeFilter, opts: WorkshopListOptions = {}): any[] {
  const now = opts.now ?? Date.now();
  return list.filter(w => {
    if (opts.focus) {
      if (!matchesFocus(w, opts.focus, now)) return false;
    } else {
      const done = isCompletedWorkshop(w);
      if (status === 'active' && (done || !isLiveAnywhere(w))) return false;
      if (status === 'inactive' && (done || isLiveAnywhere(w))) return false;
      if (status === 'completed' && !done) return false;
      if (status === 'testmode' && !isTestModeWorkshop(w)) return false;
    }
    if (!matchesSearch(w, opts.query)) return false;
    return type === 'all' || workshopTypeLabel(w) === type;
  });
}

// ───────── overview ─────────

export interface WorkshopOverview {
  total: number;
  live: number;
  inactive: number;
  completed: number;
  completedRecent: number;
  testmode: number;
  running: number;
  soon: number;
  /** Ended, not marked completed — test workshops left out (Needs attention). */
  ended: number;
}

export function workshopOverview(list: any[], now: number): WorkshopOverview {
  const o: WorkshopOverview = { total: 0, live: 0, inactive: 0, completed: 0, completedRecent: 0, testmode: 0, running: 0, soon: 0, ended: 0 };
  for (const w of list || []) {
    o.total++;
    const done = isCompletedWorkshop(w);
    if (done) o.completed++;
    else if (isLiveAnywhere(w)) o.live++;
    else o.inactive++;
    if (completedWithin(w, now)) o.completedRecent++;
    if (isTestModeWorkshop(w)) o.testmode++;
    if (isRunningToday(w, now)) o.running++;
    if (isStartingSoon(w, now)) o.soon++;
    if (needsCloseout(w, now)) o.ended++;
  }
  return o;
}

/** Live now: every active workshop, the most recent start first (no start date → by created). */
export function liveSpotlight(list: any[]): any[] {
  const key = (w: any) => workshopStartMs(w) ?? toMs(w?.created) ?? 0;
  return (list || []).filter(isActiveWorkshop).sort((a, b) => key(b) - key(a));
}

// ───────── where a workshop is in its run ─────────

export type ProgressKind = 'completed' | 'evergreen' | 'nodates' | 'upcoming' | 'running' | 'ended';
export interface WorkshopProgress { kind: ProgressKind; pct: number; label: string; sub: string; }

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function workshopProgress(w: any, now: number): WorkshopProgress {
  if (isCompletedWorkshop(w)) return { kind: 'completed', pct: 100, label: 'Completed', sub: '' };
  if (isEvergreenWorkshop(w)) {
    const days = Number(w?.evergreenWorkshopMeta?.workshopDays) || 0;
    return { kind: 'evergreen', pct: 100, label: 'Always open', sub: days ? `${plural(days, 'day')} per participant` : 'Evergreen' };
  }
  const s = workshopStartMs(w), e = workshopEndMs(w);
  if (s === null || e === null) return { kind: 'nodates', pct: 0, label: 'Dates not set', sub: '' };
  if (now < s) {
    const d = calendarDays(now, s);
    return { kind: 'upcoming', pct: 0, label: d <= 0 ? 'Starts today' : d === 1 ? 'Starts tomorrow' : `Starts in ${d} days`, sub: 'Not started yet' };
  }
  if (now > e) {
    const d = calendarDays(e, now);
    return { kind: 'ended', pct: 100, label: d <= 0 ? 'Ended today' : d === 1 ? 'Ended yesterday' : `Ended ${d} days ago`, sub: 'Not marked completed' };
  }
  const total = calendarDays(s, e) + 1;
  const day = Math.min(calendarDays(s, now) + 1, total);
  const left = calendarDays(now, e);
  return {
    kind: 'running',
    pct: Math.round((day / total) * 100),
    label: `Day ${day} of ${total}`,
    sub: left <= 0 ? 'Ends today' : left === 1 ? 'Ends tomorrow' : `Ends in ${left} days`,
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "19 Nov" / "03 Dec 2026" — fixed month names, so every browser prints the same thing (the list's own dd MMM yyyy). */
const fmt = (ms: number, withYear: boolean) => {
  const d = new Date(ms);
  const day = `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`;
  return withYear ? `${day} ${d.getFullYear()}` : day;
};

/** "19 Nov – 03 Dec 2026", or with both years when they differ; one end missing → that end only. */
export function dateRangeLabel(w: any): string {
  const s = toMs(w?.detailpage?.workshopStartDate), e = toMs(w?.detailpage?.workshopEndDate);
  if (s === null && e === null) return 'Dates not set';
  if (s === null) return `Until ${fmt(e!, true)}`;
  if (e === null) return `From ${fmt(s, true)}`;
  const sameYear = new Date(s).getFullYear() === new Date(e).getFullYear();
  return `${fmt(s, !sameYear)} – ${fmt(e, true)}`;
}
