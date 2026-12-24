/**
 * Opportunities Dashboard — pure counting engine (no Firestore, no Angular), so every rule here is
 * unit-testable and every number traces back to the people behind it.
 *
 * Rules agreed with the operator (2026-12-18):
 *  - Expected upgrade: people who upgraded in the last 90 days → their touchpoints in the 90 days
 *    BEFORE the upgrade → the touchpoint types they had noticeably more often than everyone else over
 *    the same dates = the pattern. Anyone who has not upgraded in 90 days and whose last 90 days hold
 *    70%+ of the pattern types is an expected upgrade.
 *  - Expected downgrade: a Finance & Accounts or downgrade / cancellation ticket in the last 90 days
 *    and no downgrade in the last 90 days. "Strong" when the ticket asks to cancel, refund, pause or
 *    stop EMI, downgrade or postpone, or says they cannot pay.
 *  - Going quiet: active, nothing they did themselves in the selected period, and no plan change in it.
 *  - Pitch 2-year bonus (2026-12-21): active, the full purchase value is already paid, and the journey ends in 2-12 months.
 *  - Add-on requests: an add-on sale still waiting for approval, or a ticket that mentions an add-on, not bought since.
 *  - Successfully revived: upgraded after a downgrade, or bought / upgraded after a cancellation, in the last 180 days.
 *  - JP intervention: any call that is not a sales call.
 */
import {
  Person, Touchpoint, PlanChange, ContactLog, GroupMember, PatternType, NextStepRow,
  QuietReturnRow, FlowRow, LiftRow, PlanKind, OtherSale, Extras, PanelJourney,
} from './opportunities.types';

export const DAY = 864e5;
export const WINDOW_DAYS = 180;          // history loaded from Firestore
export const PATTERN_DAYS = 90;          // upgraders of the last 90 days, 90 days before each upgrade
export const MATCH_THRESHOLD = 0.7;      // 70% of the pattern ⇒ expected upgrade
/** A touchpoint type joins the pattern when at least this share of upgraders had it … */
export const PATTERN_MIN_SHARE = 0.15;
/** … and they had it at least this many times as often as everyone else over the same dates. */
export const PATTERN_MIN_LIFT = 1.2;
export const QUIET_SPELL_DAYS = 25;      // a gap this long in their own activity is a quiet spell
export const BONUS_MONTHS = [2, 12];     // paid in full and ending this many months from now
export const MIN_FLOW_PEOPLE = 5;
export const MIN_STEP_PEOPLE = 10;     // a "best next step" needs at least this many people behind it

/** Touchpoint types that make up a "path" (the participant's key steps). */
export const KEY_TYPES = ['Workshop', 'uP! Live', 'Event attended', 'Video submitted', 'JC call', 'CTD Diagnostics', 'Referral given', 'Ticket'];

/** Ticket categories that point at a downgrade / cancellation. */
export const DOWN_CATEGORIES = ['Finance & Accounts', 'Downgrade, Cancellation & Exceptions', 'Cancellation - before Consumption', 'Cancellation - After Consumption'];
/** Words in a Finance ticket that make the downgrade signal strong. */
export const DOWN_WORDS = /cancel|refund|downgrad|pause|discontinu|stop (?:my |the |further )?(?:[\w&!]+ )?(?:emi|payments?|subscription|journey|program)|afford|financial (?:stress|issue|problem|difficult|constraint)|due to constraints|unable to pay|not able to pay|won.?t be ab\w* to pay|push the emi|postpone|between jobs|money back|(?:did ?n.?t|do ?n.?t) wish|not (?:want to )?continue/i;

// ───────────────────────────── indexing ─────────────────────────────

export interface Index {
  now: number;
  people: Map<string, Person>;
  byPid: Map<string, Touchpoint[]>;      // sorted ascending by ts
  plans: Map<string, PlanChange[]>;      // sorted ascending by ts
  contacts: Map<string, ContactLog[]>;
}

export function buildIndex(now: number, people: Person[], tps: Touchpoint[], plans: PlanChange[], contacts: ContactLog[]): Index {
  const byPid = new Map<string, Touchpoint[]>();
  for (const t of tps) {
    if (!byPid.has(t.pid)) byPid.set(t.pid, []);
    byPid.get(t.pid)!.push(t);
  }
  byPid.forEach(l => l.sort((a, b) => a.ts - b.ts));
  const pl = new Map<string, PlanChange[]>();
  for (const p of plans) {
    if (!pl.has(p.pid)) pl.set(p.pid, []);
    pl.get(p.pid)!.push(p);
  }
  pl.forEach(l => l.sort((a, b) => a.ts - b.ts));
  const cl = new Map<string, ContactLog[]>();
  for (const c of contacts) {
    if (!cl.has(c.pid)) cl.set(c.pid, []);
    cl.get(c.pid)!.push(c);
  }
  return { now, people: new Map(people.map(p => [p.pid, p])), byPid, plans: pl, contacts: cl };
}

/** Touchpoints that actually happened in [from, to): planned (not yet) and missed (did not happen) are left out. */
const tpsIn = (ix: Index, pid: string, from: number, to: number): Touchpoint[] =>
  (ix.byPid.get(pid) ?? []).filter(t => t.ts >= from && t.ts < to && t.status !== 'planned' && t.status !== 'missed');

const typesIn = (ix: Index, pid: string, from: number, to: number): Set<string> =>
  new Set(tpsIn(ix, pid, from, to).map(t => t.type));

export function lastPlan(ix: Index, pid: string, kind?: PlanKind, sinceDays?: number): PlanChange | null {
  const l = (ix.plans.get(pid) ?? []).filter(p => p.ts <= ix.now && (!kind || p.kind === kind)
    && (sinceDays == null || ix.now - p.ts < sinceDays * DAY));
  return l.length ? l[l.length - 1] : null;
}

/** Latest touchpoint of any kind that already happened. */
export function lastTouch(ix: Index, pid: string): Touchpoint | null {
  const l = (ix.byPid.get(pid) ?? []).filter(t => t.ts <= ix.now && t.status !== 'planned');
  return l.length ? l[l.length - 1] : null;
}

/** Latest thing the participant did themselves. */
export function lastOwn(ix: Index, pid: string): Touchpoint | null {
  // a missed event is theirs but not something they did: same rule as Going quiet's activity check
  const l = (ix.byPid.get(pid) ?? []).filter(t => t.own && t.ts <= ix.now && t.status !== 'planned' && t.status !== 'missed');
  return l.length ? l[l.length - 1] : null;
}

const dayStart = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

// ───────────────────────────── expected upgrade ─────────────────────────────

export interface UpgradeResult {
  pattern: PatternType[];        // every type, in or out of the pattern
  patternTypes: string[];        // the ones in the pattern
  upgraders: string[];           // pids, last 90 days
  members: GroupMember[];
}

export function expectedUpgrades(ix: Index, candidates: Person[]): UpgradeResult {
  const { now } = ix;
  const ups = new Map<string, number>();     // pid → day the latest upgrade started
  ix.plans.forEach((l, pid) => {
    const u = l.filter(p => p.kind === 'upgrade' && p.ts <= now && now - p.ts < PATTERN_DAYS * DAY);
    if (u.length) ups.set(pid, dayStart(u[u.length - 1].ts));
  });
  const upPids = [...ups.keys()].filter(pid => ix.people.has(pid));
  const others = [...ix.people.keys()].filter(pid => !ups.has(pid));
  const types = new Map<string, boolean>();
  ix.byPid.forEach(l => l.forEach(t => { if (!types.has(t.type)) types.set(t.type, t.own); }));

  const upSets = upPids.map(pid => typesIn(ix, pid, ups.get(pid)! - PATTERN_DAYS * DAY, ups.get(pid)!));
  // "Everyone else over the same dates": weight each distinct upgrade day by how many upgraded that day.
  const ends = new Map<number, number>();
  upPids.forEach(pid => ends.set(ups.get(pid)!, (ends.get(ups.get(pid)!) ?? 0) + 1));
  // type → for each upgrade day, how many of the others had it in the PATTERN_DAYS before. A touchpoint counts for
  // the days in (ts, ts + PATTERN_DAYS], so each one is visited once and marks a range (+1 at its start, -1 after
  // its end; summed below). Checking every person again for every day froze the page for over a second.
  const days = [...ends.keys()].sort((a, b) => a - b);
  const firstAfter = (ts: number): number => {
    let lo = 0, hi = days.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (days[m] > ts) hi = m; else lo = m + 1; }
    return lo;
  };
  const dayIndex = new Map(days.map((d, i) => [d, i] as [number, number]));
  const otherCounts = new Map<string, number[]>();
  types.forEach((_, type) => otherCounts.set(type, new Array(days.length + 1).fill(0)));
  for (const pid of others) {
    const coveredTo = new Map<string, number>();     // so a person counts once per type per day
    for (const t of ix.byPid.get(pid) ?? []) {       // oldest first
      if (t.status === 'planned' || t.status === 'missed') continue;
      const from = Math.max(firstAfter(t.ts), coveredTo.get(t.type) ?? 0), to = firstAfter(t.ts + PATTERN_DAYS * DAY);
      if (from >= to) continue;
      const marks = otherCounts.get(t.type)!;
      marks[from]++; marks[to]--;
      coveredTo.set(t.type, to);
    }
  }
  otherCounts.forEach(marks => { for (let i = 1; i < marks.length; i++) marks[i] += marks[i - 1]; });

  const pattern: PatternType[] = [];
  types.forEach((own, type) => {
    const upShare = upPids.length ? upSets.filter(s => s.has(type)).length / upPids.length : 0;
    let otherShare = 0;
    ends.forEach((w, end) => {
      otherShare += w * (others.length ? otherCounts.get(type)![dayIndex.get(end)!] / others.length : 0);
    });
    otherShare = upPids.length ? otherShare / upPids.length : 0;
    const lift = otherShare > 0 ? upShare / otherShare : (upShare > 0 ? null : 0);
    const inPattern = upShare >= PATTERN_MIN_SHARE && (lift == null || lift >= PATTERN_MIN_LIFT);
    pattern.push({ type, own, upShare, otherShare, lift, inPattern });
  });
  pattern.sort((a, b) => Number(b.inPattern) - Number(a.inPattern) || b.upShare - a.upShare);
  const patternTypes = pattern.filter(p => p.inPattern).map(p => p.type);

  const members: GroupMember[] = [];
  if (patternTypes.length) {
    for (const p of candidates) {
      if (ups.has(p.pid)) continue;
      const have = typesIn(ix, p.pid, now - PATTERN_DAYS * DAY, now + 1);
      const matched = patternTypes.filter(t => have.has(t));
      const score = matched.length / patternTypes.length;
      if (score >= MATCH_THRESHOLD) {
        members.push({
          pid: p.pid, score, matched, missing: patternTypes.filter(t => !have.has(t)),
          reason: `Matches ${matched.length} of ${patternTypes.length} upgrade-pattern touchpoints (${Math.round(score * 100)}%)`,
        });
      }
    }
  }
  members.sort((a, b) => b.score - a.score);
  return { pattern, patternTypes, upgraders: upPids, members };
}

// ───────────────────────────── expected downgrade ─────────────────────────────

export function expectedDowngrades(ix: Index, candidates: Person[]): GroupMember[] {
  const { now } = ix;
  const out: GroupMember[] = [];
  for (const p of candidates) {
    if (lastPlan(ix, p.pid, 'downgrade', PATTERN_DAYS)) continue;
    const sig = (ix.byPid.get(p.pid) ?? []).filter(t => t.type === 'Ticket' && now - t.ts < PATTERN_DAYS * DAY
      && t.ts <= now && DOWN_CATEGORIES.includes(t.category ?? ''));
    if (!sig.length) continue;
    const strong = sig.some(t => t.category !== 'Finance & Accounts' || DOWN_WORDS.test(t.detail ?? ''));
    const latest = sig[sig.length - 1];
    out.push({
      pid: p.pid, score: strong ? 1 : 0.5, strength: strong ? 'Strong' : 'Finance ticket only',
      reason: `${latest.category} ticket: ${(latest.detail ?? '').slice(0, 140)}`,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ───────────────────────────── going quiet / no engagement planned ─────────────────────────────

export function goingQuiet(ix: Index, candidates: Person[], periodDays: number): GroupMember[] {
  const { now } = ix;
  const out: GroupMember[] = [];
  for (const p of candidates) {
    if (p.cust !== 'Active') continue;      // locked / defaulted too: the status strip narrows it
    const own = tpsIn(ix, p.pid, now - periodDays * DAY, now + 1).some(t => t.own);
    if (own) continue;
    if ((ix.plans.get(p.pid) ?? []).some(x => x.ts <= now && now - x.ts < periodDays * DAY)) continue;
    const last = lastOwn(ix, p.pid);
    const days = last ? Math.floor((now - last.ts) / DAY) : null;
    out.push({
      pid: p.pid, score: days ?? 9999,
      reason: days == null ? `Nothing of their own in the last ${WINDOW_DAYS} days` : `Last did something themselves ${days} days ago (${last!.type})`,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

export const QUIET_BANDS: Array<{ label: string; from: number; to: number }> = [
  { label: '25–34 days', from: 25, to: 35 }, { label: '35–44 days', from: 35, to: 45 },
  { label: '45–59 days', from: 45, to: 60 }, { label: '60+ days', from: 60, to: Infinity },
];
export interface QuietBreakdown {
  bands: Array<{ label: string; pids: string[] }>;
  /** Had something booked for them since they went quiet and missed it, or had nothing booked at all. */
  why: { missed: string[]; noPlan: string[] };
  /** The last thing they did themselves, with how many people and their average days quiet. */
  last: Array<{ type: string; pids: string[]; avgDays: number | null }>;
}

/**
 * Going quiet, taken apart. Days quiet = days since the last thing they did themselves; nobody with nothing in the
 * loaded window goes in 60+. "Had plans, didn't show up" = a booked event, session or appointment they missed after
 * their last own activity (or in the loaded window when there is none).
 */
export function quietBreakdown(ix: Index, pids: string[]): QuietBreakdown {
  const bands = QUIET_BANDS.map(b => ({ label: b.label, pids: [] as string[] }));
  const why = { missed: [] as string[], noPlan: [] as string[] };
  const last = new Map<string, { pids: string[]; days: number[] }>();
  for (const pid of pids) {
    const lo = lastOwn(ix, pid);
    const days = lo ? Math.floor((ix.now - lo.ts) / DAY) : null;
    const band = days == null ? QUIET_BANDS.length - 1 : QUIET_BANDS.findIndex(b => days >= b.from && days < b.to);
    if (band >= 0) bands[band].pids.push(pid);
    const since = lo?.ts ?? ix.now - WINDOW_DAYS * DAY;
    const missed = (ix.byPid.get(pid) ?? []).some(t => t.status === 'missed' && t.ts > since && t.ts <= ix.now);
    (missed ? why.missed : why.noPlan).push(pid);
    const type = lo ? lo.type : `Nothing in ${WINDOW_DAYS} days`;
    const l = last.get(type) ?? { pids: [], days: [] };
    l.pids.push(pid);
    if (days != null) l.days.push(days);
    last.set(type, l);
  }
  return {
    bands, why,
    last: [...last.entries()].map(([type, l]) => ({
      type, pids: l.pids, avgDays: l.days.length ? Math.round(l.days.reduce((a, b) => a + b, 0) / l.days.length) : null,
    })).sort((a, b) => b.pids.length - a.pids.length),
  };
}

/** Something set up for them: a booked event or session, or an appointment / call (attended, missed or cancelled). */
export const plannedForThem = (t: Touchpoint) => t.bucket === 'planned' || t.source === 'appointments';
export function lastPlanned(ix: Index, pid: string): Touchpoint | null {
  const l = (ix.byPid.get(pid) ?? []).filter(t => plannedForThem(t) && t.ts <= ix.now);
  return l.length ? l[l.length - 1] : null;
}
export const NOPLAN_BANDS: Array<{ label: string; from: number; to: number }> = [
  { label: 'Within 30 days', from: 0, to: 31 }, { label: '31–60 days', from: 31, to: 61 },
  { label: '61–90 days', from: 61, to: 91 }, { label: '90+ days', from: 91, to: Infinity },
];
export interface NoPlanBreakdown {
  /** Days since the last thing set up for them; nothing in the loaded window → 90+. */
  bands: Array<{ label: string; pids: string[] }>;
  /** Still doing things themselves in the last N days, or quiet as well. */
  self: { active: string[]; quiet: string[] };
  /** The last thing set up for them, with how many people and their average days since. */
  last: Array<{ type: string; pids: string[]; avgDays: number | null }>;
}
export function noPlanBreakdown(ix: Index, pids: string[], quietDays: number): NoPlanBreakdown {
  const bands = NOPLAN_BANDS.map(b => ({ label: b.label, pids: [] as string[] }));
  const self = { active: [] as string[], quiet: [] as string[] };
  const last = new Map<string, { pids: string[]; days: number[] }>();
  for (const pid of pids) {
    const lp = lastPlanned(ix, pid);
    const days = lp ? Math.floor((ix.now - lp.ts) / DAY) : null;
    const band = days == null ? NOPLAN_BANDS.length - 1 : NOPLAN_BANDS.findIndex(b => days >= b.from && days < b.to);
    if (band >= 0) bands[band].pids.push(pid);
    const lo = lastOwn(ix, pid);
    (lo && ix.now - lo.ts < quietDays * DAY ? self.active : self.quiet).push(pid);
    const type = lp ? lp.type : `Nothing in ${WINDOW_DAYS} days`;
    const l = last.get(type) ?? { pids: [], days: [] };
    l.pids.push(pid);
    if (days != null) l.days.push(days);
    last.set(type, l);
  }
  return {
    bands, self,
    last: [...last.entries()].map(([type, l]) => ({
      type, pids: l.pids, avgDays: l.days.length ? Math.round(l.days.reduce((a, b) => a + b, 0) / l.days.length) : null,
    })).sort((a, b) => b.pids.length - a.pids.length),
  };
}

export const ENDS_BANDS: Array<{ label: string; from: number; to: number }> = [
  { label: 'Within 3 months', from: -Infinity, to: 3 }, { label: '3–6 months', from: 3, to: 6 },
  { label: '6–12 months', from: 6, to: 12 }, { label: '12+ months', from: 12, to: Infinity },
];
export interface UpgradeBreakdown {
  /** Events they asked to join that need an upgrade or add-on; one person can be under several. */
  asked: Array<{ event: string; kind: 'upgrade' | 'addon'; pids: string[] }>;
  /** In the group without an event request (pattern, 2-year bonus, add-on sale or ticket). */
  notAsked: string[];
  ends: Array<{ label: string; pids: string[] }>;
  noEnd: string[];
  journeys: Array<{ journey: string; pids: string[] }>;
}
export function upgradeBreakdown(ix: Index, pids: string[], requests: Array<{ pid: string; kind: 'upgrade' | 'addon'; event: string }>,
                                 kinds: Array<'upgrade' | 'addon'> = ['upgrade', 'addon']): UpgradeBreakdown {
  const inBox = new Set(pids);
  const asked = new Map<string, { event: string; kind: 'upgrade' | 'addon'; pids: Set<string> }>();
  for (const r of requests) {
    if (!inBox.has(r.pid) || !kinds.includes(r.kind)) continue;
    const k = r.kind + '|' + r.event;
    const a = asked.get(k) ?? { event: r.event, kind: r.kind, pids: new Set<string>() };
    a.pids.add(r.pid);
    asked.set(k, a);
  }
  const askedAny = new Set([...asked.values()].flatMap(a => [...a.pids]));
  const ends = ENDS_BANDS.map(b => ({ label: b.label, pids: [] as string[] }));
  const noEnd: string[] = [];
  const journeys = new Map<string, string[]>();
  const MONTH = 30.44 * DAY;
  for (const pid of pids) {
    const p = ix.people.get(pid);
    if (!p) continue;
    if (p.ends == null) noEnd.push(pid);
    else { const m = (p.ends - ix.now) / MONTH; ends[ENDS_BANDS.findIndex(b => m >= b.from && m < b.to)].pids.push(pid); }
    const j = p.journey === 'Other' ? (p.journeyName || 'Other') : p.journey;
    journeys.set(j, [...(journeys.get(j) ?? []), pid]);
  }
  return {
    asked: [...asked.values()].map(a => ({ event: a.event, kind: a.kind, pids: [...a.pids] })).sort((a, b) => b.pids.length - a.pids.length),
    notAsked: pids.filter(pid => !askedAny.has(pid)),
    ends, noEnd,
    journeys: [...journeys.entries()].map(([journey, l]) => ({ journey, pids: l })).sort((a, b) => b.pids.length - a.pids.length),
  };
}

/** Which journey-group button a person belongs to. LYL counts with FTM, as on the Segment Board. */
export function panelJourneyOf(p: Pick<Person, 'journey' | 'journeyName'>): Exclude<PanelJourney, 'All'> {
  if (p.journey === 'uP!' || p.journey === 'CPM') return p.journey;
  if (p.journey === 'BIG') return 'B!G';
  return p.journey === 'LYL' || /^\s*ftm/i.test(p.journeyName) ? 'FTM' : 'Other';
}
/** Whose journey ends between two days, both included. */
export function endingBetween(ix: Index, pids: string[], fromDay: number, toDay: number): string[] {
  return pids.filter(pid => { const e = ix.people.get(pid)?.ends; return e != null && e >= fromDay && e < toDay + DAY; });
}

/** What a downgrade ticket is asking for, first match wins. */
export const DOWN_THEMES: Array<{ label: string; re: RegExp }> = [
  { label: 'Cancel, exit or refund', re: /cancel|refund|money back|pull out|exit|discontinu|not (?:want to )?continue|(?:did ?n.?t|do ?n.?t) wish|downgrad/i },
  { label: 'Pause or stop EMI', re: /pause|stop (?:my |the |further )?(?:[\w&!]+ )?(?:emi|payments?|subscription|auto ?debit)|postpone|push the emi|\bon hold\b/i },
  { label: "Can't afford right now", re: /afford|financial (?:stress|issue|problem|difficult|constraint)|due to constraints|unable to pay|not able to pay|won.?t be ab\w* to pay|between jobs|lost (?:my )?job/i },
  { label: 'EMI or payment question', re: /emi|payment|paid|invoice|receipt|gst|loan|bajaj|debit|amount/i },
];
export const TICKET_AGE_BANDS: Array<{ label: string; from: number; to: number }> = [
  // the downgrade rule looks back PATTERN_DAYS (90), so three 30-day bands
  { label: 'Last 30 days', from: 0, to: 31 }, { label: '31–60 days ago', from: 31, to: 61 }, { label: '61–90 days ago', from: 61, to: Infinity },
];
/** The downgrade tickets that put them in the box, newest last. */
export function downTickets(ix: Index, pid: string): Touchpoint[] {
  return (ix.byPid.get(pid) ?? []).filter(t => t.type === 'Ticket' && ix.now - t.ts < PATTERN_DAYS * DAY && t.ts <= ix.now
    && DOWN_CATEGORIES.includes(t.category ?? ''));
}
export function downTheme(t: Touchpoint): string {
  const text = t.detail ?? '';
  if (t.category && t.category !== 'Finance & Accounts') return 'Cancel, exit or refund';
  return DOWN_THEMES.find(x => x.re.test(text))?.label ?? 'Other finance question';
}
export interface DownBreakdown {
  themes: Array<{ label: string; pids: string[] }>;
  categories: Array<{ label: string; pids: string[] }>;
  age: Array<{ label: string; pids: string[] }>;
  /** Already called, messaged or booked by the team in the last 14 days, or not yet. */
  contacted: { yes: string[]; no: string[] };
}
/** Expected downgrades taken apart. A person goes under the theme of their strongest ticket and the age of their newest. */
export function downBreakdown(ix: Index, pids: string[]): DownBreakdown {
  const order = [...DOWN_THEMES.map(t => t.label), 'Other finance question'];
  const themes = new Map(order.map(l => [l, [] as string[]]));
  const cats = new Map<string, string[]>();
  const age = TICKET_AGE_BANDS.map(b => ({ label: b.label, pids: [] as string[] }));
  const contacted = { yes: [] as string[], no: [] as string[] };
  for (const pid of pids) {
    const ts = downTickets(ix, pid);
    if (!ts.length) continue;
    const best = ts.map(downTheme).sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
    themes.get(best)!.push(pid);
    for (const c of new Set(ts.map(t => t.category ?? ''))) cats.set(c, [...(cats.get(c) ?? []), pid]);
    const d = Math.floor((ix.now - ts[ts.length - 1].ts) / DAY);
    age[TICKET_AGE_BANDS.findIndex(b => d >= b.from && d < b.to)].pids.push(pid);
    (contactedRecently(ix, pid) ? contacted.yes : contacted.no).push(pid);
  }
  return {
    themes: [...themes.entries()].map(([label, l]) => ({ label, pids: l })).filter(t => t.pids.length),
    categories: [...cats.entries()].map(([label, l]) => ({ label, pids: l })).sort((a, b) => b.pids.length - a.pids.length),
    age, contacted,
  };
}
export interface RevivedBreakdown {
  how: Array<{ label: string; pids: string[] }>;
  gap: Array<{ label: string; pids: string[] }>;
}
export const REVIVE_GAP_BANDS: Array<{ label: string; from: number; to: number }> = [
  { label: 'Within 30 days', from: 0, to: 31 }, { label: '31–90 days', from: 31, to: 91 }, { label: '90+ days', from: 91, to: Infinity },
];
export function revivedBreakdown(members: GroupMember[]): RevivedBreakdown {
  const how = new Map<string, string[]>();
  const gap = REVIVE_GAP_BANDS.map(b => ({ label: b.label, pids: [] as string[] }));
  for (const m of members) {
    const label = `${m.downKind === 'downgrade' ? 'Downgraded' : 'Cancelled'}, then ${m.how ?? 'came back'}`;
    how.set(label, [...(how.get(label) ?? []), m.pid]);
    if (m.from != null && m.until != null) {
      const d = Math.floor((m.until - m.from) / DAY);
      gap[REVIVE_GAP_BANDS.findIndex(b => d >= b.from && d < b.to)].pids.push(m.pid);
    }
  }
  return { how: [...how.entries()].map(([label, l]) => ({ label, pids: l })).sort((a, b) => b.pids.length - a.pids.length), gap };
}

/** Active, with nothing booked or set up for them from today on. */
export function noEngagementPlanned(ix: Index, candidates: Person[], plannedThisMonth: Set<string>): GroupMember[] {
  const { now } = ix;
  return candidates
    .filter(p => p.cust === 'Active')
    .filter(p => !plannedThisMonth.has(p.pid))
    .filter(p => !(ix.byPid.get(p.pid) ?? []).some(t => t.status === 'planned' && t.ts >= now - DAY))
    .filter(p => !(ix.contacts.get(p.pid) ?? []).some(c => c.type === 'schedule' && (c.dueTs ?? 0) >= now - DAY))
    .map(p => ({ pid: p.pid, score: 0, reason: 'Nothing planned or booked from today on' }));
}

/** Already called, messaged or booked by the team in the last N days. */
export function contactedRecently(ix: Index, pid: string, days = 14): boolean {
  const from = ix.now - days * DAY;
  if ((ix.contacts.get(pid) ?? []).some(c => c.ts >= from)) return true;
  return (ix.byPid.get(pid) ?? []).some(t => t.ts >= from && t.ts <= ix.now + 30 * DAY && t.jp);
}

/** Future scheduled call from the activity log. */
export function nextScheduled(ix: Index, pid: string): ContactLog | null {
  const l = (ix.contacts.get(pid) ?? []).filter(c => c.type === 'schedule' && (c.dueTs ?? 0) >= ix.now - DAY)
    .sort((a, b) => (a.dueTs ?? 0) - (b.dueTs ?? 0));
  return l[0] ?? null;
}

// ───────────────────────────── 2-year bonus / add-ons / revived ─────────────────────────────

const monthsFrom = (ts: number, months: number) => { const d = new Date(ts); d.setMonth(d.getMonth() + months); return d.getTime(); };
const shortDate = (ts: number) => new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** Active, whole purchase value already paid, journey ending in `BONUS_MONTHS`. Soonest first. */
/** Made a bulk payment (Watson), still active, and the journey ends 2 to 12 months from now. Soonest to end first. */
export function bonusPitch(ix: Index, candidates: Person[], bulk: Extras['bulk']): GroupMember[] {
  const from = monthsFrom(ix.now, BONUS_MONTHS[0]), to = monthsFrom(ix.now, BONUS_MONTHS[1]);
  return candidates
    .filter(p => p.cust === 'Active' && bulk.has(p.pid) && p.ends != null && p.ends >= from && p.ends <= to)
    .sort((a, b) => a.ends! - b.ends!)
    .map(p => {
      const b = bulk.get(p.pid)!;
      return { pid: p.pid, score: 0, reason: `Bulk payment ${shortDate(b.last)}${b.count > 1 ? ` (${b.count} in all)` : ''} · journey ends ${shortDate(p.ends!)} (in ${Math.round((p.ends! - ix.now) / (30.44 * DAY))} months)` };
    });
}

const ADDON_WORDS = /\badd[\s-]?ons?\b/i;

/**
 * Asked for an add-on in the loaded window and has not bought one since. Latest first. Asks = an event request that needs
 * an add-on (Event Participation Confirmations' rule), an add-on sale waiting for approval, or a ticket about an add-on.
 */
export function addonRequests(ix: Index, candidates: Person[], sales: OtherSale[], requests: Extras['requests']): GroupMember[] {
  const since = ix.now - WINDOW_DAYS * DAY;
  const by = new Map<string, OtherSale[]>();
  for (const s of sales) if (s.kind !== 'new') by.set(s.pid, [...(by.get(s.pid) ?? []), s]);
  const asks = groupBy(requests.filter(r => r.kind === 'addon'), r => r.pid);
  const out: Array<GroupMember & { ts: number }> = [];
  for (const p of candidates) {
    const mine = by.get(p.pid) ?? [];
    const asked = [
      ...(asks.get(p.pid) ?? []).map(r => ({ ts: r.ts, reason: `Asked to join ${r.event}${r.eventTs ? ` (${shortDate(r.eventTs)})` : ''}: needs an add-on` })),
      ...mine.filter(s => s.kind === 'addon-requested').map(s => ({ ts: s.ts, reason: `Add-on sale waiting for approval: ${s.label}` })),
      ...(ix.byPid.get(p.pid) ?? []).filter(t => t.type === 'Ticket' && ADDON_WORDS.test(t.detail ?? ''))
        .map(t => ({ ts: t.ts, reason: `Ticket about an add-on: ${(t.detail ?? '').slice(0, 140)}` })),
    ].filter(a => a.ts >= since && a.ts <= ix.now + DAY).sort((a, b) => b.ts - a.ts)[0];
    if (!asked || mine.some(s => s.kind === 'addon-bought' && s.ts > asked.ts)) continue;
    out.push({ pid: p.pid, score: 0, ts: asked.ts, reason: `${asked.reason} (${shortDate(asked.ts)})` });
  }
  return out.sort((a, b) => b.ts - a.ts);
}

/** Asked to join an event their journey does not include (Event Participation Confirmations: "upgrade"), not upgraded since. */
export function upgradeRequests(ix: Index, candidates: Person[], requests: Extras['requests']): GroupMember[] {
  const asks = groupBy(requests.filter(r => r.kind === 'upgrade'), r => r.pid);
  const out: Array<GroupMember & { ts: number }> = [];
  for (const p of candidates) {
    const r = (asks.get(p.pid) ?? []).sort((a, b) => b.ts - a.ts)[0];
    if (!r || upgradedAfter(ix, p.pid, r.ts)) continue;
    const n = asks.get(p.pid)!.length;
    out.push({ pid: p.pid, score: 0, ts: r.ts, reason: `Asked to join ${r.event}${r.eventTs ? ` (${shortDate(r.eventTs)})` : ''} on ${shortDate(r.ts)}: needs an upgrade${n > 1 ? ` · ${n} such requests` : ''}` });
  }
  return out.sort((a, b) => b.ts - a.ts);
}

function groupBy<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return m;
}

/**
 * Went down, then came back in the loaded window and has not gone down again. After a downgrade only an upgrade
 * counts: a downgrade can itself write a new sale for the smaller journey. Latest first.
 */
export function revived(ix: Index, candidates: Person[], sales: OtherSale[]): GroupMember[] {
  const fresh = new Map<string, OtherSale[]>();
  for (const s of sales) if (s.kind === 'new') fresh.set(s.pid, [...(fresh.get(s.pid) ?? []), s]);
  const out: GroupMember[] = [];
  for (const p of candidates) {
    const plans = (ix.plans.get(p.pid) ?? []).filter(x => x.ts <= ix.now);
    const down = plans.filter(x => x.kind !== 'upgrade').pop();
    if (!down) continue;
    const back = [
      ...plans.filter(x => x.kind === 'upgrade').map(x => ({ ts: x.ts, how: 'upgraded', label: x.label })),
      ...(down.kind === 'cancelled' ? fresh.get(p.pid) ?? [] : []).map(x => ({ ts: x.ts, how: 'bought again', label: x.label })),
    ].filter(x => x.ts <= ix.now && dayStart(x.ts) > dayStart(down.ts)).sort((a, b) => a.ts - b.ts)[0];
    if (!back || ix.now - back.ts >= WINDOW_DAYS * DAY) continue;
    out.push({
      pid: p.pid, score: back.ts, from: down.ts, until: back.ts, how: back.how, downKind: down.kind,
      reason: `${down.kind === 'downgrade' ? 'Downgraded' : 'Cancelled'} ${shortDate(down.ts)}, ${back.how} ${shortDate(back.ts)}${back.label ? ' · ' + back.label : ''}`,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

// ───────────────────────────── paths ─────────────────────────────

/** What a person did for each step of a path, by name: newest first, at most three per step. */
export function namedSteps(ix: Index, pid: string, steps: string[], from = 0, until = Infinity): Array<{ type: string; names: string; more: number }> {
  return [...new Set(steps)].map(type => {
    const names = [...new Set((ix.byPid.get(pid) ?? [])
      .filter(t => t.type === type && t.ts >= from && t.ts <= Math.min(until, ix.now) && t.status !== 'planned' && t.status !== 'missed')
      .sort((a, b) => b.ts - a.ts)
      .map(t => t.label + (t.stage ? ` (${t.stage})` : '')))];
    return { type, names: names.slice(0, 3).join(', '), more: Math.max(0, names.length - 3) };
  }).filter(s => s.names);
}

/** Key touchpoint types in the order they first happened, inside the loaded window. */
export function pathOf(ix: Index, pid: string, until = Infinity, from = 0): Array<{ type: string; ts: number }> {
  const seen = new Set<string>();
  const out: Array<{ type: string; ts: number }> = [];
  for (const t of ix.byPid.get(pid) ?? []) {
    if (t.ts < from || t.ts > until || t.ts > ix.now || t.status === 'planned' || t.status === 'missed') continue;
    if (!KEY_TYPES.includes(t.type) || seen.has(t.type)) continue;
    seen.add(t.type);
    out.push({ type: t.type, ts: t.ts });
  }
  return out;
}

const upgradedAfter = (ix: Index, pid: string, ts: number) =>
  (ix.plans.get(pid) ?? []).some(p => p.kind === 'upgrade' && p.ts >= ts && p.ts <= ix.now);

export function nextStepRows(ix: Index, active: Person[]): NextStepRow[] {
  const paths = new Map<string, Array<{ type: string; ts: number }>>();
  ix.people.forEach((_, pid) => paths.set(pid, pathOf(ix, pid)));
  const activeSet = new Set(active.filter(p => !lastPlan(ix, p.pid, undefined, PATTERN_DAYS)).map(p => p.pid));
  const prefixes = new Map<string, string[]>();
  paths.forEach(path => {
    for (let n = 0; n <= Math.min(2, path.length - 1); n++) {
      const pre = path.slice(0, n).map(s => s.type);
      prefixes.set(pre.join('›'), pre);
    }
  });
  const rows: NextStepRow[] = [];
  prefixes.forEach(pre => {
    const stats = new Map<string, { n: number; up: number }>();
    const here: string[] = [];
    paths.forEach((path, pid) => {
      if (pre.some((t, i) => path[i]?.type !== t)) return;
      if (path.length === pre.length) { if (activeSet.has(pid)) here.push(pid); return; }
      const nx = path[pre.length];
      const s = stats.get(nx.type) ?? { n: 0, up: 0 };
      s.n++;
      if (upgradedAfter(ix, pid, nx.ts)) s.up++;
      stats.set(nx.type, s);
    });
    const opts = [...stats.entries()].filter(([, s]) => s.n >= MIN_STEP_PEOPLE)
      .map(([type, s]) => ({ type, rate: s.up / s.n, n: s.n, up: s.up }))
      .sort((a, b) => b.rate - a.rate || b.n - a.n);
    if (!opts.length) return;
    const best = opts[0];
    const rest = [...stats.entries()].filter(([t]) => t !== best.type);
    const restN = rest.reduce((a, [, s]) => a + s.n, 0);
    rows.push({
      path: pre, best: best.type, bestRate: best.rate, bestUp: best.up, bestN: best.n,
      others: opts.map(o => ({ type: o.type, rate: o.rate })),
      otherRate: restN ? rest.reduce((a, [, s]) => a + s.up, 0) / restN : null,
      hereNow: here,
    });
  });
  return rows.sort((a, b) => a.path.length - b.path.length || b.hereNow.length - a.hereNow.length);
}

// ───────────────────────────── quiet → back → upgraded ─────────────────────────────

export function quietReturns(ix: Index): QuietReturnRow[] {
  const agg = new Map<string, { spells: number; up: number }>();
  let total = 0;
  ix.byPid.forEach((l, pid) => {
    const own = l.filter(t => t.own && t.ts <= ix.now && t.status !== 'planned' && t.status !== 'missed');
    for (let i = 1; i <= own.length; i++) {
      const prev = own[i - 1].ts;
      const next = own[i];
      const gapEnd = next ? next.ts : ix.now;
      if (gapEnd - prev < QUIET_SPELL_DAYS * DAY) continue;
      const through = next ? next.type : "Didn't come back";
      const a = agg.get(through) ?? { spells: 0, up: 0 };
      a.spells++;
      if (next && upgradedAfter(ix, pid, next.ts)) a.up++;
      agg.set(through, a);
      total++;
    }
  });
  return [...agg.entries()].map(([through, a]) => ({
    through, spells: a.spells, share: total ? a.spells / total : 0, laterUpgraded: a.spells ? a.up / a.spells : 0,
  })).sort((x, y) => y.spells - x.spells);
}

// ───────────────────────────── upgrade flows ─────────────────────────────

export function upgradeFlows(ix: Index): { rows: FlowRow[]; average: number } {
  const agg = new Map<string, { steps: string[]; n: number; up: number; days: number[]; now: string[] }>();
  let withPath = 0, withUp = 0;
  ix.people.forEach((p, pid) => {
    const path = pathOf(ix, pid).slice(0, 3);
    if (!path.length) return;
    withPath++;
    const lastTs = path[path.length - 1].ts;
    const up = (ix.plans.get(pid) ?? []).find(x => x.kind === 'upgrade' && x.ts >= lastTs && x.ts <= ix.now);
    if (up) withUp++;
    for (let n = 1; n <= path.length; n++) {
      const steps = path.slice(0, n).map(s => s.type);
      const key = steps.join('›');
      const a = agg.get(key) ?? { steps, n: 0, up: 0, days: [], now: [] };
      a.n++;
      const u = (ix.plans.get(pid) ?? []).find(x => x.kind === 'upgrade' && x.ts >= path[n - 1].ts && x.ts <= ix.now);
      if (u) {
        a.up++;
        a.days.push(Math.max(0, (u.ts - path[0].ts) / DAY));   // purchasedate is overwritten by the upgrade itself, so measure from the first step
      } else if (p.status === 'Active' && n === path.length) a.now.push(pid);
      agg.set(key, a);
    }
  });
  const rows = [...agg.values()].filter(a => a.n >= MIN_FLOW_PEOPLE && a.up > 0).map(a => ({
    steps: a.steps, followed: a.n, upgraded: a.up, rate: a.up / a.n,
    avgDaysToUpgrade: a.days.length ? Math.round(a.days.reduce((x, y) => x + y, 0) / a.days.length) : null,
    onItNow: a.now,
  }));
  return { rows, average: withPath ? withUp / withPath : 0 };
}

// ───────────────────────────── touchpoint lift ─────────────────────────────

export function touchpointLift(ix: Index, up: UpgradeResult, active: Person[]): LiftRow[] {
  const { now } = ix;
  const downs: Array<{ pid: string; end: number }> = [];
  ix.plans.forEach((l, pid) => l.filter(p => p.kind !== 'upgrade' && p.ts <= now && now - p.ts < PATTERN_DAYS * DAY)
    .slice(-1).forEach(p => downs.push({ pid, end: dayStart(p.ts) })));
  const ups = up.upgraders.map(pid => ({ pid, end: dayStart(lastPlan(ix, pid, 'upgrade')!.ts) }));
  const steady = active.filter(p => !lastPlan(ix, p.pid, undefined, PATTERN_DAYS));
  return up.pattern.map(pt => {
    const byJourney: Record<string, number> = {};
    let upgradedAfterN = 0;
    for (const u of ups) {
      if (!typesIn(ix, u.pid, u.end - PATTERN_DAYS * DAY, u.end).has(pt.type)) continue;
      upgradedAfterN++;
      const j = ix.people.get(u.pid)?.journey ?? 'Other';
      byJourney[j] = (byJourney[j] ?? 0) + 1;
    }
    const downAfter = downs.filter(d => typesIn(ix, d.pid, d.end - PATTERN_DAYS * DAY, d.end).has(pt.type)).length;
    const atNow = steady.filter(p => typesIn(ix, p.pid, now - PATTERN_DAYS * DAY, now + 1).has(pt.type)).map(p => p.pid);
    const canMiss = (ix.byPid.size && [...ix.byPid.values()].some(l => l.some(t => t.type === pt.type && t.status === 'missed')));
    const missed2 = canMiss ? steady.filter(p => (ix.byPid.get(p.pid) ?? [])
      .filter(t => t.type === pt.type && t.status === 'missed' && now - t.ts < WINDOW_DAYS * DAY).length >= 2).map(p => p.pid) : null;
    return { type: pt.type, own: pt.own, lift: pt.lift, upgradedAfter: upgradedAfterN, byJourney, downAfter, atNow, missed2 };
  }).filter(r => r.upgradedAfter || r.downAfter || r.atNow.length)
    .sort((a, b) => (b.lift ?? 99) - (a.lift ?? 99));
}

// ───────────────────────────── suggested action ─────────────────────────────

/** Rule-based "what to do" text for a person, from the box they are in. */
export function suggestedAction(box: string, m: GroupMember | undefined, person: Person | undefined): { text: string; priority: 'High' | 'Medium' | 'Low' } {
  switch (box) {
    case 'down':
      if (m?.strength === 'Strong') return { text: 'Call about their ticket first — offer an EMI pause or a date change before anything else', priority: 'High' };
      return { text: 'Close their finance ticket and confirm the next EMI date', priority: 'Medium' };
    case 'up':
      return { text: `Pitch the next product after ${person?.journeyName || 'their journey'}`, priority: 'Medium' };
    case 'bulk':
      return { text: 'Pitch the 2-year bonus before their journey ends', priority: 'Medium' };
    case 'addon':
      return { text: 'Call about the add-on they asked for', priority: 'High' };
    case 'upreq':
      return { text: 'Call about the event they asked for: it needs an upgrade', priority: 'High' };
    case 'revived':
      return { text: 'Welcome them back and book their next session', priority: 'Low' };
    case 'quiet':
      return { text: 'Personal call from their coach', priority: 'Medium' };
    case 'noplan':
      return { text: 'Book their next session or event', priority: 'Low' };
    default:
      return { text: 'Say hello while they are on — call when the session ends', priority: 'Low' };
  }
}
