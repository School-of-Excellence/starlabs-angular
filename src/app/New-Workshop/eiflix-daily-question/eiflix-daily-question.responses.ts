// EiFlix Daily Question — viewing the answers (2026-12-10). Mockup: specs/journals/2026-12-10-eiflix-daily-question-responses/mockup.html.
// Built first as Option B (Question | Responses in the question dialog); the same day the operator switched to Option A: a
// Responses tab (the month's questions dated today or before, each with its count, and the picked one's answers). The
// calendar keeps its answer counts. Journal: specs/journals/2026-12-10-eiflix-daily-question-responses.md.
// The answers table sorts by any column and has pages since the same day (eiflix-daily-question.table.ts).
//
// Pure: no Angular, no Firestore. Unit-tested in eiflix-daily-question.responses.unit.spec.ts. Not a component (no hooks).
//
// An answer is ciquestions/{qid}/responses/{profileId}. Only the apps write it, field for field the same on web and mobile
// (workshop/lib/workshop_v2/services/daily_question_service.dart and EiFlix-Mobile-prod/lib/services/daily_question_service.dart,
// `_answerData`):
//   profileid, uid, questionid, date, answeredon (the day it was given, in the settings' zone), restored, type,
//   answertext (text) | answer (single choice) | answers (multiple choice),
//   platform_name ('eiflixweb' | 'eiflixapp'), answeredfrom ('eiflixappwidget': the phone's home screen widget only),
//   createdat (server time).
// An answer keeps the option's WORDING, and the dialog still lets an answered question's options change: an answer whose
// wording is no longer an option gets its own bar after the options, so it is never dropped from the counts.
import {
  AnswerCount, DailyQuestion, MonthRef, QuestionType, addMonths, dayKey, groupByDate, isRealDay, monthRange,
} from './eiflix-daily-question.model';
import { SortColumn, SortKey, SortState, sortRows } from './eiflix-daily-question.table';

export type AnswerSource = 'web' | 'app' | 'widget' | 'other';
export const SOURCE_LABEL: Record<AnswerSource, string> = { web: 'Web', app: 'App', widget: 'Widget', other: '—' };
/** `answeredfrom` on answers saved from the mobile home screen widget (its `platform_name` stays 'eiflixapp'). */
export const WIDGET_ANSWERED_FROM = 'eiflixappwidget';
/** A text answer longer than this (or with more lines than LONG_ANSWER_LINES) folds to 4 lines with "Show more". */
export const LONG_ANSWER_CHARS = 200;
export const LONG_ANSWER_LINES = 4;

export interface ResponseRow {
  /** The doc id: the answering profile. */
  profileId: string;
  kind: 'text' | 'choice';
  /** Text answers. */
  text: string;
  /** Choice answers: the picked wordings, each once ([] = answered without picking, allowed when not required). */
  choices: string[];
  restored: boolean;
  /** `answeredon` when it is a real day, else ''. */
  answeredOn: string;
  /** `createdat` in ms; null when missing. */
  atMs: number | null;
  source: AnswerSource;
}

/** A plain map (not null, not an array, not a class instance). */
const isMap = (v: unknown): v is Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

/** A Firestore Timestamp (toMillis or seconds/nanoseconds), a Date or a number of ms; null otherwise. */
export function timeMillis(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.getTime() : null;
  if (typeof v === 'object') {
    const o = v as { toMillis?: unknown; seconds?: unknown; nanoseconds?: unknown };
    if (typeof o.toMillis === 'function') {
      const ms = (o.toMillis as () => unknown).call(v);
      return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
    }
    if (typeof o.seconds === 'number' && Number.isFinite(o.seconds)) {
      const ns = typeof o.nanoseconds === 'number' && Number.isFinite(o.nanoseconds) ? o.nanoseconds : 0;
      return o.seconds * 1000 + Math.floor(ns / 1e6);
    }
  }
  return null;
}

/** The picked wordings: strings only (nulls and blanks dropped), each once, in the order given. */
function choiceList(values: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    if (v === null || v === undefined || typeof v === 'object') continue;
    const s = String(v);
    if (!s.trim() || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

export function sourceOf(data: Record<string, unknown>): AnswerSource {
  if (str(data['answeredfrom']) === WIDGET_ANSWERED_FROM) return 'widget';
  const p = str(data['platform_name']);
  if (p === 'eiflixweb') return 'web';
  if (p === 'eiflixapp') return 'app';
  return 'other';
}

/**
 * One answer doc → a row; null when the data is not a map. The answer field decides the kind (answers → several choices,
 * answer → one choice, answertext → text); with none of them, the doc's own `type`, then the question's type.
 */
export function parseResponse(id: string, data: unknown, questionType: QuestionType): ResponseRow | null {
  if (!id || !isMap(data)) return null;
  let kind: 'text' | 'choice';
  let text = '';
  let choices: string[] = [];
  const answers = data['answers'];
  if (Array.isArray(answers)) {
    kind = 'choice';
    choices = choiceList(answers);
  } else if (data['answer'] !== undefined && data['answer'] !== null) {
    kind = 'choice';
    choices = choiceList([data['answer']]);
  } else if (data['answertext'] !== undefined && data['answertext'] !== null) {
    kind = 'text';
    text = str(data['answertext']);
  } else {
    const t = str(data['type']);
    kind = (t === 'text' || t === 'radio' || t === 'checkbox' ? t : questionType) === 'text' ? 'text' : 'choice';
  }
  const on = data['answeredon'];
  return {
    profileId: id,
    kind,
    text,
    choices,
    restored: data['restored'] === true,
    answeredOn: isRealDay(on) ? on : '',
    atMs: timeMillis(data['createdat']),
    source: sourceOf(data),
  };
}

/** Earliest answer first; answers without a time last; then by profile id (a stable order). */
export function compareRows(a: ResponseRow, b: ResponseRow): number {
  if (a.atMs !== b.atMs) {
    if (a.atMs === null) return 1;
    if (b.atMs === null) return -1;
    return a.atMs - b.atMs;
  }
  return a.profileId < b.profileId ? -1 : a.profileId > b.profileId ? 1 : 0;
}

/** Every answer doc → rows in answer-time order (invalid docs skipped). */
export function parseResponses(docs: Array<{ id: string; data: unknown }>, questionType: QuestionType): ResponseRow[] {
  const rows: ResponseRow[] = [];
  for (const d of docs) {
    const r = parseResponse(d.id, d.data, questionType);
    if (r) rows.push(r);
  }
  return rows.sort(compareRows);
}

export interface ResponseSummary { total: number; onTime: number; restored: number; }

/** Answers / On time / Restored: "Restored" is the answer's own `restored` flag, nothing else. */
export function summarize(rows: ResponseRow[]): ResponseSummary {
  const restored = rows.filter(r => r.restored).length;
  return { total: rows.length, onTime: rows.length - restored, restored };
}

export interface OptionBar {
  label: string;
  count: number;
  /** Of all answers (an empty answer picks none, a multiple-choice answer can pick several). */
  pct: number;
  /** A wording that is no longer one of the options (renamed or removed after it was answered). */
  extra: boolean;
}

/**
 * One bar per option, in the question's order (0 included); then each answered wording that is no longer an option,
 * most picked first. Matching is on the exact wording, as the apps store it.
 */
export function optionBars(options: string[], rows: ResponseRow[]): OptionBar[] {
  const total = rows.length;
  const counts = new Map<string, number>();
  for (const r of rows) for (const c of r.choices) counts.set(c, (counts.get(c) ?? 0) + 1);
  const pct = (n: number) => (total ? Math.round((n * 100) / total) : 0);
  const bars: OptionBar[] = [];
  const listed = new Set<string>();
  for (const o of options) {
    if (!o.trim() || listed.has(o)) continue;
    listed.add(o);
    const n = counts.get(o) ?? 0;
    bars.push({ label: o, count: n, pct: pct(n), extra: false });
  }
  const extras = [...counts.entries()].filter(([label]) => !listed.has(label))
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [label, n] of extras) bars.push({ label, count: n, pct: pct(n), extra: true });
  return bars;
}

const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * When it was answered, in the settings' zone: `6:12 am`; with the day in front when it is not the question's day
 * (`10 Dec, 8:10 pm`), and the year too when that differs (`2 Jan 2027, 9:00 am`). `—` without a time.
 */
export function formatAnswerTime(atMs: number | null, questionDate: string, utcOffsetMinutes: number): string {
  if (atMs === null) return '—';
  const t = new Date(atMs + utcOffsetMinutes * 60_000);
  const h = t.getUTCHours();
  const time = `${h % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  const day = dayKey(atMs, utcOffsetMinutes);
  if (day === questionDate) return time;
  const [y, m, d] = day.split('-').map(Number);
  const year = day.slice(0, 4) === questionDate.slice(0, 4) ? '' : ` ${y}`;
  return `${d} ${MON3[m - 1]}${year}, ${time}`;
}

export interface PersonName { name: string; email: string; }

/** Name and email from a profile_data / participant metadata / new_user_data doc; null when it has neither. */
export function personFrom(data: unknown): PersonName | null {
  if (!isMap(data)) return null;
  const name = str(data['name'] || data['fullname']).trim();
  const email = str(data['email']).trim();
  return name || email ? { name, email } : null;
}

/** The Name cell: the name over the email; the email alone; or, found nowhere, the profile id (shown muted). */
export function whoFor(profileId: string, p: PersonName | null | undefined): { main: string; sub: string; isId: boolean } {
  if (!p || (!p.name && !p.email)) return { main: profileId, sub: '', isId: true };
  if (!p.name) return { main: p.email, sub: '', isId: false };
  return { main: p.name, sub: p.email, isId: false };
}

export function isLongAnswer(text: string): boolean {
  return text.length > LONG_ANSWER_CHARS || text.split('\n').length > LONG_ANSWER_LINES;
}

/** One table row, ready to show. */
export interface ResponseView extends ResponseRow {
  main: string;
  sub: string;
  isId: boolean;
  /** A new user (the shared rule: a new_user_data doc not moved to existing); shown as the New tag. */
  isNew: boolean;
  time: string;
  from: string;
  long: boolean;
}

export function responseView(
  r: ResponseRow, p: (PersonName & { isNew?: boolean }) | null | undefined, questionDate: string, utcOffsetMinutes: number,
): ResponseView {
  return {
    ...r,
    ...whoFor(r.profileId, p),
    isNew: !!p?.isNew,
    time: formatAnswerTime(r.atMs, questionDate, utcOffsetMinutes),
    from: SOURCE_LABEL[r.source],
    long: r.kind === 'text' && isLongAnswer(r.text),
  };
}

/** The search: name, email or profile id contains it (case-insensitive). Empty → every row. */
export function filterViews(views: ResponseView[], search: string): ResponseView[] {
  const q = search.trim().toLowerCase();
  if (!q) return views;
  return views.filter(v => v.main.toLowerCase().includes(q) || v.sub.toLowerCase().includes(q) || v.profileId.toLowerCase().includes(q));
}

export type RespCol = 'name' | 'answer' | 'answered' | 'from';

/** The answers table's columns, in order. */
export const RESP_COLUMNS: readonly SortColumn<RespCol>[] = [
  { col: 'name', label: 'Name', first: 'asc' },
  { col: 'answer', label: 'Answer', first: 'asc' },
  { col: 'answered', label: 'Answered', first: 'desc' },
  { col: 'from', label: 'From', first: 'asc' },
];

/** As the table opened before it could sort: Answered, earliest first (compareRows). */
export const RESP_DEFAULT_SORT: SortState<RespCol> = { col: 'answered', dir: 'asc' };

/** What each column sorts by. No value (last either way): a row showing the profile id (no name), no answer, no time, From `—`. */
export function respSortKey(v: ResponseView, col: RespCol): SortKey {
  switch (col) {
    case 'name': return v.isId ? '' : v.main;
    case 'answer': return v.kind === 'choice' ? v.choices.join(', ') : v.text.trim();
    case 'answered': return v.atMs;
    case 'from': return v.source === 'other' ? '' : v.from;
  }
}

/** A sorted copy; ties keep the table's own order (answer time, then profile id). */
export function sortResponseViews(views: readonly ResponseView[], sort: SortState<RespCol>): ResponseView[] {
  return sortRows<ResponseView>(views, v => respSortKey(v, sort.col), sort.dir, compareRows);
}

/** Only a question dated today or before can have answers (the apps never offer a future one). */
export const canHaveAnswers = (q: DailyQuestion, today: string): boolean => isRealDay(q.date) && q.date <= today;

/** The calendar count: the number when there are answers; `—` when the count could not be read; nothing otherwise. */
export function countLabel(r: AnswerCount | undefined): string {
  if (!r) return '';
  if (!r.ok) return '—';
  return r.count > 0 ? String(r.count) : '';
}

// ─────────────────────────── the Responses tab (Option A) ───────────────────────────

/**
 * The Responses tab's list: the month's questions dated today or before (switched-off ones too: they can have answers),
 * newest day first; within a day the calendar's order (enabled first, then the document id). Duplicate ids kept once.
 */
export function responseList(questions: DailyQuestion[], today: string): DailyQuestion[] {
  const byDate = groupByDate(questions.filter(q => canHaveAnswers(q, today)));
  return [...byDate.keys()].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)).flatMap(d => byDate.get(d) ?? []);
}

/** The dates read for a month: its first day up to its last day or today, whichever comes first; null after today. */
export function responseRange(month: MonthRef, today: string): { from: string; to: string } | null {
  const { first, last } = monthRange(month);
  if (!isRealDay(today) || first > today) return null;
  return { from: first, to: last < today ? last : today };
}

/** Next month opens only while it starts on or before today (no future months: nothing there can have answers). */
export const hasLaterMonth = (month: MonthRef, today: string): boolean => monthRange(addMonths(month, 1)).first <= today;

/** The question picked after the list is read (again): the same one while it is still listed, else the newest. */
export const pickAfterLoad = (list: DailyQuestion[], prevId: string | null): DailyQuestion | null =>
  list.find(q => q.id === prevId) ?? list[0] ?? null;

/** The list's count: every number, 0 included; `—` when the count could not be read; nothing until it is known. */
export function listCountLabel(r: AnswerCount | undefined): string {
  if (!r) return '';
  return r.ok ? String(r.count) : '—';
}
