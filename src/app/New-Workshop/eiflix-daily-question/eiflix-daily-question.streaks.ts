// EiFlix Daily Question — the Streaks tab (2026-12-10). Approved mockup:
// specs/journals/2026-12-10-eiflix-daily-question-streaks/mockup.html. Journal:
// specs/journals/2026-12-10-eiflix-daily-question-responses.md.
//
// Pure: no Angular, no Firestore. Unit-tested in eiflix-daily-question.streaks.unit.spec.ts. Not a component (no hooks).
//
// Who is listed: ONLY the people with a streak record, ciquestions/_streaks/responses/{profileId} (written by the apps
// when someone answers; never written here). Each person's status is the apps' own rule for today, copied from
// planDailyQuestion + restoresUsedThisMonth (workshop/lib/workshop_v2/utils/daily_streak_logic.dart; the mobile copy
// EiFlix-Mobile-prod/lib/utils/daily_streak_logic.dart is the same), worked out with the SAVED settings:
//   answered today                                   → 'done'    (Answered today)
//   no enabled question missed since the last answer → 'todo'    (Not answered yet: the streak ends if today is skipped)
//   missed 1..maxmisseddays question days (any number for restoreanydayusers), restore on, a restore left this month
//                                                    → 'restore' (Can restore)
//   otherwise                                        → 'lost'    (Streak lost; the app shows 0)
// Days without an enabled question never count as missed. The missed days are the apps' own read, per person
// (questionsBetween in daily_question_service.dart + the controller's limit): the docs with last < date < today on the
// STORED date string, ordered by date then doc id, the first `maxmisseddays + 1` (400 for restoreanydayusers) — and
// only then are the switched-off docs and those DailyQuestion.fromMap rejects dropped (they still use up the limit).
//
// The table sorts by any column and has pages since the same day (eiflix-daily-question.table.ts).
//
// "New" = the shared new-user rule of every other StarLabs screen (content-analytics.engine.ts isStillNewUser, the
// workshop and EiFlix ops dashboards): the profile id has a new_user_data doc whose movedtoexist is not true.
import { SettingsForm, DEFAULT_MAX_MISSED_DAYS, DEFAULT_RESTORES_PER_MONTH, isRealDay, parseQuestionData } from './eiflix-daily-question.model';
import { PersonName, personFrom, whoFor } from './eiflix-daily-question.responses';
import { SortColumn, SortKey, SortState, sortRows } from './eiflix-daily-question.table';

export interface StreakRecord {
  profileId: string;
  firstStreakDate: string;
  currentStreak: number;
  longestStreak: number;
  streakStartDate: string;
  lastAnsweredDate: string;
  totalAnswered: number;
  restores: Array<{ on: string; days: string[] }>;
}

const isMap = (v: unknown): v is Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

/** Dart `_int`: an int as is, a num truncated, otherwise `int.tryParse('$v') ?? fallback`. */
function dartInt(v: unknown, fallback: number): number {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : fallback;
  const s = str(v).trim();
  return /^[+-]?\d+$/.test(s) ? parseInt(s, 10) : fallback;
}

/** `UserStreak.fromMap`: no `lastanswereddate` → not a streak (skipped, as in the apps). */
export function parseStreak(id: string, data: unknown): StreakRecord | null {
  if (!id || !isMap(data)) return null;
  const last = str(data['lastanswereddate']).trim();
  if (!last) return null;
  const raw = data['restores'];
  const restores: Array<{ on: string; days: string[] }> = [];
  if (Array.isArray(raw)) {
    for (const r of raw) {
      if (!isMap(r)) continue;
      const days = r['days'];
      restores.push({ on: str(r['on']), days: Array.isArray(days) ? days.map(str) : [] });
    }
  }
  return {
    profileId: id,
    firstStreakDate: str(data['firststreakdate'] ?? last).trim(),
    currentStreak: dartInt(data['currentstreak'], 0),
    longestStreak: dartInt(data['longeststreak'], 0),
    streakStartDate: str(data['streakstartdate'] ?? last).trim(),
    lastAnsweredDate: last,
    totalAnswered: dartInt(data['totalanswered'], 0),
    restores,
  };
}

export function parseStreaks(docs: Array<{ id: string; data: unknown }>): StreakRecord[] {
  const out: StreakRecord[] = [];
  for (const d of docs) {
    const s = parseStreak(d.id, d.data);
    if (s) out.push(s);
  }
  return out;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const fmt = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();   // m = 1..12

/**
 * `restoreMonthStart`: the latest day on or before `today` whose day-of-month is the first streak day's (clamped to short
 * months), never before the first streak day. A first streak day that is not a real day: the restore month is today on.
 */
export function restoreMonthStart(firstStreakDate: string, today: string): string {
  if (!isRealDay(firstStreakDate) || !isRealDay(today)) return today;
  const [fy, fm, fd] = firstStreakDate.split('-').map(Number);
  const [ty, tm] = today.split('-').map(Number);
  const candidate = (y: number, m: number) => fmt(y, m, Math.min(fd, daysIn(y, m)));
  let start = candidate(ty, tm);
  if (start > today) start = tm === 1 ? candidate(ty - 1, 12) : candidate(ty, tm - 1);
  const first = fmt(fy, fm, fd);
  return start < first ? first : start;
}

/** Restores made in the current restore month, as of today. */
export function restoresUsedThisMonth(s: StreakRecord, today: string): number {
  const start = restoreMonthStart(s.firstStreakDate, today);
  return s.restores.filter(r => r.on >= start && r.on <= today).length;
}

export interface StreakRules {
  restoreEnabled: boolean;
  maxMissedDays: number;
  restoresPerMonth: number;
  anyDay: ReadonlySet<string>;
}

/** The SAVED settings (never an unsaved edit: the apps go by what is saved). */
export function rulesFrom(form: SettingsForm): StreakRules {
  return {
    restoreEnabled: form.restoreEnabled,
    maxMissedDays: form.maxmisseddays ?? DEFAULT_MAX_MISSED_DAYS,
    restoresPerMonth: form.permonth ?? DEFAULT_RESTORES_PER_MONTH,
    anyDay: new Set(form.anyday),
  };
}

export type StreakStatus = 'todo' | 'restore' | 'done' | 'lost';
export const STATUS_LABEL: Record<StreakStatus, string> = {
  todo: 'Not answered yet', restore: 'Can restore', done: 'Answered today', lost: 'Streak lost',
};
/** The list order: who can still be helped first. */
export const STATUS_ORDER: readonly StreakStatus[] = ['todo', 'restore', 'done', 'lost'];

export interface StreakState {
  status: StreakStatus;
  /** Enabled question days missed since the last answer. */
  missed: number;
  /** Can restore, and today is the last day: one more missed question and the streak is lost. */
  lastDay: boolean;
  /** The number the app shows the person now (0 when lost). */
  shown: number;
  used: number;
}

/**
 * The apps' rule for one person today. `questionDays`: the dates of ENABLED questions (any order, repeats allowed);
 * `today` in the settings' zone.
 */
/** A question doc as the apps' missed-day read sees it. */
export interface GapDoc {
  id: string;
  /** The stored `date`, untrimmed: the apps' range query and its order run on it. */
  rawDate: string;
  /** The trimmed date (Dart DailyQuestion.date). */
  date: string;
  /** DailyQuestion.fromMap accepts it and `enabled != false`: a missed day when it falls in the gap. */
  counts: boolean;
}

export interface StreakQuestions {
  /** Every question doc of the read window, in the apps' order (stored date, then doc id). */
  gap: GapDoc[];
  /** Today has a question the apps show (watchQuestionOn: date == today, the first 5 docs, one valid and enabled). */
  todayHasQuestion: boolean;
}

const byRawDateThenId = (a: GapDoc, b: GapDoc): number =>
  a.rawDate < b.rawDate ? -1 : a.rawDate > b.rawDate ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * The raw question docs of the read window → what the apps' two reads would see. Only a string `date` is ever matched
 * by their range / equality queries. The reserved `_streaks` doc is not skipped: the apps' queries do not skip it.
 */
export function streakQuestionsFrom(docs: Array<{ id: string; data: unknown }>, today: string): StreakQuestions {
  const gap: GapDoc[] = [];
  const onToday: Array<{ id: string; shows: boolean }> = [];
  for (const d of docs) {
    const data = d.data;
    if (!d.id || !isMap(data)) continue;
    const rawDate = data['date'];
    if (typeof rawDate !== 'string') continue;
    const q = parseQuestionData(d.id, data);
    const counts = !!q && data['enabled'] !== false;
    gap.push({ id: d.id, rawDate, date: q?.date ?? rawDate.trim(), counts });
    if (rawDate === today) onToday.push({ id: d.id, shows: counts });
  }
  gap.sort(byRawDateThenId);
  onToday.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { gap, todayHasQuestion: onToday.slice(0, 5).some(t => t.shows) };
}

/** The question days this person missed, as their app reads them (see the header). */
export function missedDaysFor(s: StreakRecord, rules: StreakRules, today: string, gap: readonly GapDoc[]): string[] {
  const limit = rules.anyDay.has(s.profileId) ? 400 : rules.maxMissedDays + 1;
  const read = gap.filter(g => g.rawDate > s.lastAnsweredDate && g.rawDate < today).slice(0, limit);
  const days = new Set<string>();
  for (const g of read) if (g.counts && g.date > s.lastAnsweredDate && g.date < today) days.add(g.date);
  return [...days];
}

export function streakState(s: StreakRecord, rules: StreakRules, today: string, questions: StreakQuestions): StreakState {
  const used = restoresUsedThisMonth(s, today);
  if (s.lastAnsweredDate === today) return { status: 'done', missed: 0, lastDay: false, shown: s.currentStreak, used };
  const todayHasQuestion = questions.todayHasQuestion;
  const missed = missedDaysFor(s, rules, today, questions.gap).length;
  if (!missed) return { status: 'todo', missed: 0, lastDay: false, shown: s.currentStreak, used };
  const anyDay = rules.anyDay.has(s.profileId);
  const withinDays = anyDay || missed <= rules.maxMissedDays;
  if (rules.restoreEnabled && withinDays && used < rules.restoresPerMonth) {
    return { status: 'restore', missed, lastDay: !anyDay && todayHasQuestion && missed === rules.maxMissedDays, shown: s.currentStreak, used };
  }
  return { status: 'lost', missed, lastDay: false, shown: 0, used };
}

/** "Missed 1 day" / "Missed 2 days · last day" (Can restore only). */
export function missedLabel(st: StreakState): string {
  if (st.status !== 'restore') return '';
  return `Missed ${st.missed} ${st.missed === 1 ? 'day' : 'days'}${st.lastDay ? ' · last day' : ''}`;
}

const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `9 Dec`; with the year when it is not today's year; anything that is not a real day as it is stored. */
export function dayLabel(key: string, today: string): string {
  if (!isRealDay(key)) return key;
  const [y, m, d] = key.split('-').map(Number);
  return `${d} ${MON3[m - 1]}${key.slice(0, 4) === today.slice(0, 4) ? '' : ` ${y}`}`;
}

/** The shared new-user rule (content-analytics.engine.ts isStillNewUser): a new_user_data doc not moved to existing. */
export const isStillNewUser = (newUserDoc: unknown): boolean => isMap(newUserDoc) && newUserDoc['movedtoexist'] !== true;

export interface PersonInfo extends PersonName { isNew: boolean; }

/**
 * One person from their three docs (undefined = no doc): the name and email of the first of profile_data, participant
 * metadata, new_user_data that has either; New from new_user_data alone.
 */
export function combinePerson(profile: unknown, participant: unknown, newUser: unknown): PersonInfo {
  for (const d of [profile, participant, newUser]) {
    const p = personFrom(d);
    if (p) return { ...p, isNew: isStillNewUser(newUser) };
  }
  return { name: '', email: '', isNew: isStillNewUser(newUser) };
}

export interface StreakView {
  profileId: string;
  main: string;
  sub: string;
  isId: boolean;
  isNew: boolean;
  status: StreakStatus;
  statusLabel: string;
  missedText: string;
  shown: number;
  best: number;
  last: string;
  answers: number;
  first: string;
  restores: string;
  /** Every restore of the month used. */
  full: boolean;
  /** For sorting: the stored last-answered and first days when they are real days (else ''), and the restores used. */
  lastDay: string;
  firstDay: string;
  used: number;
}

export function streakView(s: StreakRecord, st: StreakState, p: PersonInfo | undefined, rules: StreakRules, today: string): StreakView {
  return {
    profileId: s.profileId,
    ...whoFor(s.profileId, p),
    isNew: !!p?.isNew,
    status: st.status,
    statusLabel: STATUS_LABEL[st.status],
    missedText: missedLabel(st),
    shown: st.shown,
    best: s.longestStreak,
    last: dayLabel(s.lastAnsweredDate, today),
    answers: s.totalAnswered,
    first: dayLabel(s.firstStreakDate, today),
    restores: `${st.used}/${rules.restoresPerMonth}`,
    full: st.used >= rules.restoresPerMonth,
    lastDay: isRealDay(s.lastAnsweredDate) ? s.lastAnsweredDate : '',
    firstDay: isRealDay(s.firstStreakDate) ? s.firstStreakDate : '',
    used: st.used,
  };
}

/** Status order, then the streak the app shows (longest first), then the best streak, then name, then id. */
export function compareStreakViews(a: StreakView, b: StreakView): number {
  return STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
    || b.shown - a.shown
    || b.best - a.best
    || a.main.toLowerCase().localeCompare(b.main.toLowerCase())
    || (a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0);
}

export type StreakCol = 'name' | 'status' | 'streak' | 'best' | 'last' | 'answers' | 'first' | 'restores';

/** The table's columns, in order. */
export const STREAK_COLUMNS: readonly SortColumn<StreakCol>[] = [
  { col: 'name', label: 'Name', first: 'asc' },
  { col: 'status', label: 'Status', first: 'asc' },
  { col: 'streak', label: 'Streak', first: 'desc' },
  { col: 'best', label: 'Best', first: 'desc' },
  { col: 'last', label: 'Last answered', first: 'desc' },
  { col: 'answers', label: 'Answers', first: 'desc' },
  { col: 'first', label: 'First answer', first: 'desc' },
  { col: 'restores', label: 'Restores', first: 'desc' },
];

/** As the table opened before it could sort: Status (STATUS_ORDER), then compareStreakViews. */
export const STREAK_DEFAULT_SORT: SortState<StreakCol> = { col: 'status', dir: 'asc' };

/** What each column sorts by. No value (last either way): a row showing the profile id (no name), no real day. */
export function streakSortKey(v: StreakView, col: StreakCol): SortKey {
  switch (col) {
    case 'name': return v.isId ? '' : v.main;
    case 'status': return STATUS_ORDER.indexOf(v.status);
    case 'streak': return v.shown;
    case 'best': return v.best;
    case 'last': return v.lastDay;
    case 'answers': return v.answers;
    case 'first': return v.firstDay;
    case 'restores': return v.used;
  }
}

/** A sorted copy; ties keep the table's own order (compareStreakViews). */
export function sortStreakViews(views: readonly StreakView[], sort: SortState<StreakCol>): StreakView[] {
  return sortRows(views, v => streakSortKey(v, sort.col), sort.dir, compareStreakViews);
}

export type StreakFilter = 'all' | StreakStatus | 'new';

export function streakCounts(views: StreakView[]): Record<StreakFilter, number> {
  const c: Record<StreakFilter, number> = { all: views.length, todo: 0, restore: 0, done: 0, lost: 0, new: 0 };
  for (const v of views) {
    c[v.status]++;
    if (v.isNew) c.new++;
  }
  return c;
}

/** The card picked, then the search (name, email or profile id, case-insensitive). */
export function filterStreakViews(views: StreakView[], filter: StreakFilter, search: string): StreakView[] {
  const q = search.trim().toLowerCase();
  return views.filter(v =>
    (filter === 'all' || (filter === 'new' ? v.isNew : v.status === filter))
    && (!q || v.main.toLowerCase().includes(q) || v.sub.toLowerCase().includes(q) || v.profileId.toLowerCase().includes(q)));
}

/** Every streak person, ready to show, in list order. */
export function buildStreakViews(
  streaks: StreakRecord[], people: ReadonlyMap<string, PersonInfo>, rules: StreakRules, today: string, questions: StreakQuestions,
): StreakView[] {
  return streaks
    .map(s => streakView(s, streakState(s, rules, today, questions), people.get(s.profileId), rules, today))
    .sort(compareStreakViews);
}

/** The earliest real last-answered day (where the question read for the missed days starts); '' when none. */
export function earliestLastAnswered(streaks: StreakRecord[]): string {
  let min = '';
  for (const s of streaks) if (isRealDay(s.lastAnsweredDate) && (!min || s.lastAnsweredDate < min)) min = s.lastAnsweredDate;
  return min;
}
