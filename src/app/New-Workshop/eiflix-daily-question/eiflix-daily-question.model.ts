// EiFlix Daily Question configuration — the pure rules (2026-12-08; plan specs/plans/2026-12-08-eiflix-daily-question-config.md,
// journal specs/journals/2026-12-08-eiflix-daily-question-config.md, approved mockup B).
//
// Pure: no Angular, no Firestore. Unit-tested in eiflix-daily-question.model.unit.spec.ts. Not a component (no hooks).
//
// The parse rules copy the apps exactly, so this screen shows what the apps will show:
//   web    workshop/lib/workshop_v2/models/daily_streak_models.dart  (StreakSettings.fromMap, defaultTexts, DailyQuestion.fromMap)
//   web    workshop/lib/workshop_v2/utils/daily_streak_logic.dart    (streakDayKey)
//   mobile EiFlix-Mobile-prod/lib/services/daily_question_widget/daily_question_widget_data.dart (kDailyQuestionWidgetTexts)

export const SETTINGS_COLLECTION = 'classify';
export const SETTINGS_DOC = 'eiflixstreak';
export const QUESTIONS_COLLECTION = 'ciquestions';
export const RESPONSES_COLLECTION = 'responses';
/** `ciquestions/_streaks/responses/*` holds every user's streak. Never listed, read, written or deleted here. */
export const RESERVED_QUESTION_ID = '_streaks';

export const DEFAULT_UTC_OFFSET = 330;
export const DEFAULT_MAX_MISSED_DAYS = 2;
export const DEFAULT_RESTORES_PER_MONTH = 5;
export const DEFAULT_MAX_LENGTH = 500;
export const MAX_LENGTH_MIN = 1;
export const MAX_LENGTH_MAX = 5000;

const DAY_MS = 86_400_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// ─────────────────────────── wording keys ───────────────────────────

/** The 12 app keys — StreakSettings.defaultTexts (web and mobile are identical). */
export const APP_TEXT_DEFAULTS = {
  title: 'Daily Question',
  today: 'Today',
  answer: 'Answer',
  streak: 'day streak',
  history: 'History',
  signin: 'Sign in to answer',
  answered: 'Answered',
  restoretitle: 'Restore your streak',
  restoremessage: 'Answer the questions you missed to keep your streak going.',
  skip: 'Skip',
  submit: 'Submit',
  error: "Couldn't save your answer. Please try again.",
} as const;

/** The 5 phone-widget keys — mobile kDailyQuestionWidgetTexts. */
export const WIDGET_TEXT_DEFAULTS = {
  widgetopen: 'Tap to answer in EiFlix',
  widgetnone: 'No question today',
  widgetsaving: 'Saving…',
  widgetload: "Tap to load today's question",
  widgetloading: 'Loading…',
} as const;

export type AppTextKey = keyof typeof APP_TEXT_DEFAULTS;
export type WidgetTextKey = keyof typeof WIDGET_TEXT_DEFAULTS;
export type TextKey = AppTextKey | WidgetTextKey;
export const TEXT_DEFAULTS: Record<TextKey, string> = { ...APP_TEXT_DEFAULTS, ...WIDGET_TEXT_DEFAULTS };
export const TEXT_KEYS = Object.keys(TEXT_DEFAULTS) as TextKey[];
const TEXT_KEY_SET = new Set<string>(TEXT_KEYS);

// ─────────────────────────── Dart-compatible primitives ───────────────────────────

/** A plain map (Dart `is Map`): not null, not an array, not a class instance such as a Timestamp. */
const isMap = (v: unknown): v is Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/** Dart `_int(v, fallback)`: an int as is, a num truncated, otherwise `int.tryParse('$v') ?? fallback`. */
export function dartInt(v: unknown, fallback: number): number {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.trunc(v) : fallback;
  if (typeof v === 'bigint') return Number(v);
  if (typeof v !== 'string') return fallback;
  const s = v.trim();
  if (/^[+-]?\d+$/.test(s)) return parseInt(s, 10);
  if (/^[+-]?0x[0-9a-f]+$/i.test(s)) return (s.startsWith('-') ? -1 : 1) * parseInt(s.replace(/^[+-]/, '').slice(2), 16);
  return fallback;
}

/** Dart `'${v ?? ''}'`. */
const dartStr = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

// ─────────────────────────── day keys (settings' zone, never the browser's) ───────────────────────────

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
const fmtUtc = (d: Date) => `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** `YYYY-MM-DD` of `nowMs` shifted by `utcOffsetMinutes` — the apps' `streakDayKey`. */
export function dayKey(nowMs: number, utcOffsetMinutes: number): string {
  return fmtUtc(new Date(nowMs + utcOffsetMinutes * 60_000));
}

/** `YYYY-MM-DD` in the right shape (the apps' only check). */
export const isDayKeyShape = (s: unknown): s is string => typeof s === 'string' && DAY_RE.test(s);

/** A real calendar day (`2026-02-30` is not). */
export function isRealDay(s: unknown): s is string {
  if (!isDayKeyShape(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

const parseDay = (key: string): Date => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

export const addDays = (key: string, n: number): string => fmtUtc(new Date(parseDay(key).getTime() + n * DAY_MS));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON3 = MONTHS.map(m => m.slice(0, 3));
const WEEKDAY3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** `9 Dec 2026` (the clash line). */
export function formatDayShort(key: string): string {
  if (!isRealDay(key)) return '';
  const d = parseDay(key);
  return `${d.getUTCDate()} ${MON3[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** `Tue, 8 Dec 2026` (the date field). */
export function formatDayLong(key: string): string {
  if (!isRealDay(key)) return '';
  return `${WEEKDAY3[parseDay(key).getUTCDay()]}, ${formatDayShort(key)}`;
}

/** `Wed, 9 Dec` (the Responses list). */
export function formatDayNoYear(key: string): string {
  if (!isRealDay(key)) return '';
  const d = parseDay(key);
  return `${WEEKDAY3[d.getUTCDay()]}, ${d.getUTCDate()} ${MON3[d.getUTCMonth()]}`;
}

// ─────────────────────────── month grid ───────────────────────────

export interface MonthRef { year: number; month: number; }   // month 1..12

export function monthOf(key: string): MonthRef {
  const [y, m] = key.split('-').map(Number);
  return { year: y, month: m };
}

export function addMonths(ref: MonthRef, n: number): MonthRef {
  const i = ref.year * 12 + (ref.month - 1) + n;
  return { year: Math.floor(i / 12), month: (i % 12 + 12) % 12 + 1 };
}

export const monthTitle = (ref: MonthRef): string => `${MONTHS[ref.month - 1]} ${ref.year}`;

/** First and last day of the month. */
export function monthRange(ref: MonthRef): { first: string; last: string } {
  const first = `${pad(ref.year, 4)}-${pad(ref.month)}-01`;
  const next = addMonths(ref, 1);
  const last = addDays(`${pad(next.year, 4)}-${pad(next.month)}-01`, -1);
  return { first, last };
}

export interface GridDay { key: string; day: number; inMonth: boolean; }

/** Whole weeks, Monday first, covering the month (December 2026 → Mon 30 Nov … Sun 3 Jan). */
export function monthGrid(ref: MonthRef): GridDay[] {
  const { first, last } = monthRange(ref);
  const mondayIndex = (parseDay(first).getUTCDay() + 6) % 7;     // Mon 0 … Sun 6
  const start = addDays(first, -mondayIndex);
  const lastIndex = (parseDay(last).getUTCDay() + 6) % 7;
  const end = addDays(last, 6 - lastIndex);
  const out: GridDay[] = [];
  for (let k = start; k <= end; k = addDays(k, 1)) {
    out.push({ key: k, day: parseDay(k).getUTCDate(), inMonth: k >= first && k <= last });
  }
  return out;
}

// ─────────────────────────── questions ───────────────────────────

export type QuestionType = 'text' | 'radio' | 'checkbox';
export const TYPE_LABEL: Record<QuestionType, string> = { text: 'Text', radio: 'Single choice', checkbox: 'Multiple choice' };

export interface DailyQuestion {
  id: string;
  date: string;
  enabled: boolean;
  question: string;
  description: string;
  type: QuestionType;
  options: string[];
  maxlength: number;
  required: boolean;
}

/**
 * `DailyQuestion.fromMap`, plus the reserved id: null when the apps would not show it.
 * A stored date that is not exactly `YYYY-MM-DD` (e.g. a trailing space) reads as OFF: the apps find a day's question
 * with an equality query on the raw string, so it is never shown on that day. Its first save writes the trimmed date.
 */
export function parseQuestion(id: string, data: unknown): DailyQuestion | null {
  if (!id || id === RESERVED_QUESTION_ID) return null;
  return parseQuestionData(id, data);
}

/** parseQuestion without the reserved-id rule: what Dart DailyQuestion.fromMap makes of any doc (the Streaks tab). */
export function parseQuestionData(id: string, data: unknown): DailyQuestion | null {
  if (!id || !isMap(data)) return null;
  const rawDate = data['date'];
  const date = dartStr(rawDate).trim();
  const question = dartStr(data['question']).trim();
  if (!DAY_RE.test(date) || !question) return null;
  const t = dartStr(data['type']).trim().toLowerCase();
  const type: QuestionType = t === 'checkbox' ? 'checkbox' : t === 'radio' ? 'radio' : 'text';
  const raw = data['options'];
  // Dart `'$e'` (no `?? ''` here): a null option reads as the text "null" in the apps, so it does here too.
  const options = Array.isArray(raw) ? raw.map(e => (e === null || e === undefined ? 'null' : String(e)).trim()).filter(s => s.length > 0) : [];
  if (type !== 'text' && options.length === 0) return null;
  return {
    id,
    date,
    enabled: data['enabled'] !== false && rawDate === date,
    question,
    description: dartStr(data['description']).trim(),
    type,
    options,
    maxlength: Math.min(MAX_LENGTH_MAX, Math.max(MAX_LENGTH_MIN, dartInt(data['maxlength'], DEFAULT_MAX_LENGTH))),
    required: data['required'] !== false,
  };
}

/** Docs → questions; the reserved doc and anything the apps would drop are skipped. */
export function parseQuestions(docs: Array<{ id: string; data: unknown }>): DailyQuestion[] {
  const out: DailyQuestion[] = [];
  for (const d of docs) {
    const q = parseQuestion(d.id, d.data);
    if (q) out.push(q);
  }
  return out;
}

/**
 * Enabled first, then the document id in code-unit order (Firestore's order for the ASCII auto-ids): the order of the
 * apps' equality query, so the first enabled question listed is the one the apps show. Not localeCompare, which is not
 * Firestore's order (case).
 */
const dayOrder = (a: DailyQuestion, b: DailyQuestion) =>
  Number(b.enabled) - Number(a.enabled) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Every question of each date, enabled first. Duplicate ids (two reads that overlap) are kept once. */
export function groupByDate(questions: DailyQuestion[]): Map<string, DailyQuestion[]> {
  const seen = new Set<string>();
  const map = new Map<string, DailyQuestion[]>();
  for (const q of questions) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    const list = map.get(q.date) ?? [];
    list.push(q);
    map.set(q.date, list);
  }
  map.forEach(list => list.sort(dayOrder));
  return map;
}

/** The latest date with an enabled question, or '' when there is none. */
export function lastEnabledDay(questions: DailyQuestion[]): string {
  let last = '';
  for (const q of questions) if (q.enabled && q.date > last) last = q.date;
  return last;
}

/** The first day from `today` on without an enabled question (the default date of "Add question"). */
export function nextFreeDay(today: string, questions: DailyQuestion[]): string {
  const taken = new Set(questions.filter(q => q.enabled).map(q => q.date));
  let k = today;
  for (let i = 0; i < 3660 && taken.has(k); i++) k = addDays(k, 1);
  return k;
}

// ─────────────────────────── calendar cells ───────────────────────────

/**
 * out      — another month's day: number only.
 * question — has questions (all of them listed, enabled first).
 * gap      — empty, from today on, before the last day with an enabled question: amber "No question".
 * empty    — empty, from today on, after that: dashed "+".
 * past     — empty and before today: plain, no "+".
 */
export type DayKind = 'out' | 'question' | 'gap' | 'empty' | 'past';

export interface DayCell {
  key: string;
  day: number;
  kind: DayKind;
  isToday: boolean;
  isPast: boolean;
  /** Has questions and none of them is on. */
  allOff: boolean;
  /** Some on and some off (the off ones get their own Off tag). */
  mixed: boolean;
  questions: DailyQuestion[];
}

export function classifyDay(key: string, inMonth: boolean, today: string, questions: DailyQuestion[], lastEnabled: string): DayKind {
  if (!inMonth) return 'out';
  if (questions.length) return 'question';
  if (key < today) return 'past';
  return lastEnabled && key < lastEnabled ? 'gap' : 'empty';
}

export function buildCalendar(ref: MonthRef, today: string, questions: DailyQuestion[], lastEnabled: string): DayCell[] {
  const byDate = groupByDate(questions);
  return monthGrid(ref).map(g => {
    const qs = g.inMonth ? byDate.get(g.key) ?? [] : [];
    const on = qs.filter(q => q.enabled).length;
    return {
      key: g.key,
      day: g.day,
      kind: classifyDay(g.key, g.inMonth, today, qs, lastEnabled),
      isToday: g.inMonth && g.key === today,
      isPast: g.inMonth && g.key < today,
      allOff: qs.length > 0 && on === 0,
      mixed: on > 0 && on < qs.length,
      questions: qs,
    };
  });
}

// ─────────────────────────── the question dialog ───────────────────────────

export interface QuestionDraft {
  /** null for a new question. */
  id: string | null;
  date: string;
  type: QuestionType;
  question: string;
  description: string;
  options: string[];
  /** Empty (null / '') = the default 500. */
  maxlength: number | string | null;
  required: boolean;
  enabled: boolean;
}

export function newDraft(date: string): QuestionDraft {
  return { id: null, date, type: 'text', question: '', description: '', options: [], maxlength: null, required: true, enabled: true };
}

export function draftFrom(q: DailyQuestion): QuestionDraft {
  return {
    id: q.id,
    date: q.date,
    type: q.type,
    question: q.question,
    description: q.description,
    options: [...q.options],
    maxlength: q.type === 'text' ? q.maxlength : null,
    required: q.required,
    enabled: q.enabled,
  };
}

/** A choice type always has at least one option row to type in. */
export function withType(d: QuestionDraft, type: QuestionType): QuestionDraft {
  const options = type !== 'text' && d.options.length === 0 ? [''] : d.options;
  return { ...d, type, options };
}

const isBlank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

/** The max length to store: empty → 500; null when it is not a whole number in 1..5000. */
export function maxLengthValue(v: number | string | null): number | null {
  if (isBlank(v)) return DEFAULT_MAX_LENGTH;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isInteger(n) && n >= MAX_LENGTH_MIN && n <= MAX_LENGTH_MAX ? n : null;
}

export interface DraftContext {
  /** The saved question being edited; null for a new one. */
  original: DailyQuestion | null;
  /** Today in the settings' zone. */
  today: string;
  /** Has answers — or the count is not known (pending / failed): fail closed. */
  answered: boolean;
  /** The known questions on the draft's date (a fresh query right before the write). */
  sameDate: DailyQuestion[];
}

/**
 * A saved question whose day is over (dated before today, in the settings' zone): view only. No edit, no switching on or
 * off, no move and no delete (operator 2026-12-10: "when a day completed dont allow to Edit question / delete").
 */
export const isDayClosed = (original: DailyQuestion | null, today: string): boolean =>
  !!original && isRealDay(original.date) && original.date < today;

export interface DraftCheck {
  questionOk: boolean;
  optionsOk: boolean;
  maxLengthOk: boolean;
  dateOk: boolean;
  /** A new question on a past day, a past question switched on, or a date moved into the past. */
  pastBlocked: boolean;
  /** The date of an answered question was changed. */
  dateLockBroken: boolean;
  /** The saved question's day is over: nothing can be saved (isDayClosed). */
  dayClosed: boolean;
  /** Another ENABLED question on the same date while this one is on. */
  clash: DailyQuestion | null;
  canSave: boolean;
}

export function checkDraft(d: QuestionDraft, ctx: DraftContext): DraftCheck {
  const questionOk = d.question.trim().length > 0;
  const optionsOk = d.type === 'text' || d.options.some(o => o.trim().length > 0);
  const maxLengthOk = d.type !== 'text' || maxLengthValue(d.maxlength) !== null;
  const dateOk = isRealDay(d.date);
  const o = ctx.original;
  const dateChanged = !!o && d.date !== o.date;
  const turningOn = d.enabled && (!o || !o.enabled);
  const pastBlocked = dateOk && d.date < ctx.today && (!o || dateChanged || turningOn);
  const dateLockBroken = !!o && ctx.answered && dateChanged;
  const clash = dateOk && d.enabled
    ? ctx.sameDate.find(q => q.enabled && q.date === d.date && q.id !== d.id && q.id !== RESERVED_QUESTION_ID) ?? null
    : null;
  const dayClosed = isDayClosed(o, ctx.today);
  const canSave = questionOk && optionsOk && maxLengthOk && dateOk && !pastBlocked && !dateLockBroken && !clash && !dayClosed;
  return { questionOk, optionsOk, maxLengthOk, dateOk, pastBlocked, dateLockBroken, dayClosed, clash, canSave };
}

/**
 * The fields a save writes — nothing else (updatedat / createdat are added by the write).
 * Text: no options. Choice: no maxlength.
 */
export function questionPayload(d: QuestionDraft): Record<string, unknown> {
  const out: Record<string, unknown> = {
    date: d.date,
    question: d.question.trim(),
    type: d.type,
    description: d.description.trim(),
    enabled: !!d.enabled,
    required: !!d.required,
  };
  if (d.type === 'text') out['maxlength'] = maxLengthValue(d.maxlength) ?? DEFAULT_MAX_LENGTH;
  else out['options'] = d.options.map(s => s.trim()).filter(s => s.length > 0);
  return out;
}

// ─────────────────────────── answers / delete ───────────────────────────

export type AnswerCount = { ok: true; count: number } | { ok: false };

/** The aggregate's raw `count` → an AnswerCount; anything that is not a whole number ≥ 0 is a failed count. */
export function answerCountFrom(raw: unknown): AnswerCount {
  const n = typeof raw === 'number' ? raw : typeof raw === 'bigint' ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= 0 ? { ok: true, count: n } : { ok: false };
}

/** Fail closed: a count that failed counts as "has answers". */
export const hasAnswers = (r: AnswerCount): boolean => !r.ok || r.count > 0;

export const deleteDecision = (r: AnswerCount): 'blocked' | 'confirm' => (hasAnswers(r) ? 'blocked' : 'confirm');

/** The dialog's view of the answers. 'counting' (not known yet) and 'unknown' (the count failed) count as answered. */
export type AnswersState = 'none' | 'some' | 'counting' | 'unknown';

export const answersStateFrom = (r: AnswerCount): AnswersState => (!r.ok ? 'unknown' : r.count > 0 ? 'some' : 'none');

/** Fail closed: only a count of exactly 0 is "no answers"; the date stays locked otherwise. */
export const isAnsweredState = (s: AnswersState): boolean => s !== 'none';

/**
 * Save question, decided right before the write:
 * - 'locked'  — the date of a saved question moved and the fresh recount shows answers, failed, or did not run;
 * - 'blocked' — the dialog rules fail against the FRESH read of the date (a clash the dialog never saw blocks too);
 * - 'write'   — otherwise.
 */
export function planQuestionSave(
  d: QuestionDraft, original: DailyQuestion | null, today: string, fresh: DailyQuestion[], recount: AnswerCount | null,
): 'write' | 'locked' | 'blocked' {
  if (original && d.date !== original.date && (recount === null || hasAnswers(recount))) return 'locked';
  return checkDraft(d, { original, today, answered: false, sameDate: fresh }).canSave ? 'write' : 'blocked';
}

export const deleteConfirmText = (question: string): string => `Delete "${question}"?`;

/** Defence in depth: the data layer refuses any path on the reserved doc. */
export function assertWritableId(id: string | null | undefined): string {
  const s = (id ?? '').trim();
  if (!s || s === RESERVED_QUESTION_ID || s.includes('/')) throw new Error(`Refusing to touch ciquestions/${s || '(empty)'}`);
  return s;
}

// ─────────────────────────── settings (classify/eiflixstreak) ───────────────────────────

export interface SettingsForm {
  enabled: boolean;
  utcoffsetminutes: number;
  restoreEnabled: boolean;
  maxmisseddays: number | null;
  permonth: number | null;
  anyday: string[];
  texts: Record<TextKey, string>;
}

export interface ParsedSettings {
  form: SettingsForm;
}

const blankTexts = (): Record<TextKey, string> =>
  TEXT_KEYS.reduce((acc, k) => { acc[k] = ''; return acc; }, {} as Record<TextKey, string>);

/**
 * `StreakSettings.fromMap`: a missing doc (null) gives the app defaults (`StreakSettings.off`).
 * Only the known wording keys are read; any other `texts` key is never shown and never written, so it survives.
 */
export function parseSettings(data: unknown): ParsedSettings {
  const m = isMap(data) ? data : {};
  const r = isMap(m['restore']) ? (m['restore'] as Record<string, unknown>) : {};
  const users = m['restoreanydayusers'];
  const anyday: string[] = [];
  if (Array.isArray(users)) {
    for (const u of users) {
      if (typeof u !== 'string') continue;
      const s = u.trim();
      if (s && !anyday.includes(s)) anyday.push(s);
    }
  }
  const texts = blankTexts();
  const rawTexts = m['texts'];
  if (isMap(rawTexts)) {
    for (const [k, v] of Object.entries(rawTexts)) {
      if (typeof v === 'string' && TEXT_KEY_SET.has(k)) texts[k as TextKey] = v;
    }
  }
  return {
    form: {
      enabled: m['enabled'] === true,
      utcoffsetminutes: dartInt(m['utcoffsetminutes'], DEFAULT_UTC_OFFSET),
      restoreEnabled: r['enabled'] === true,
      maxmisseddays: dartInt(r['maxmisseddays'], DEFAULT_MAX_MISSED_DAYS),
      permonth: dartInt(r['permonth'], DEFAULT_RESTORES_PER_MONTH),
      anyday,
      texts,
    },
  };
}

export interface SettingsCheck { maxMissedOk: boolean; perMonthOk: boolean; offsetOk: boolean; ok: boolean; }

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
// Lower bounds as drawn (min 1 / min 0); the upper bound only stops a typo like 1e9 reaching the apps.
const maxMissedValid = (v: unknown): boolean => isInt(v) && v >= 1 && v <= 9999;
const perMonthValid = (v: unknown): boolean => isInt(v) && v >= 0 && v <= 9999;

/**
 * The restore numbers only count while Restore is on: their inputs are disabled when it is off, so a bad stored value
 * there must not block every other Save (the "Show in app" switch included). While Restore is off a bad number is
 * never written (changedMergeFields), so the stored value stays.
 */
export function checkSettings(f: SettingsForm): SettingsCheck {
  const maxMissedOk = !f.restoreEnabled || maxMissedValid(f.maxmisseddays);
  const perMonthOk = !f.restoreEnabled || perMonthValid(f.permonth);
  const offsetOk = isInt(f.utcoffsetminutes) && f.utcoffsetminutes >= -720 && f.utcoffsetminutes <= 840;
  return { maxMissedOk, perMonthOk, offsetOk, ok: maxMissedOk && perMonthOk && offsetOk };
}

/**
 * The header Save: only once the settings loaded (never after a failed load, so defaults never overwrite live
 * values), while nothing is saving, with a change, and a valid form.
 */
export const settingsSaveAllowed = (load: string, saving: boolean, dirty: boolean, ok: boolean): boolean =>
  load === 'ready' && !saving && dirty && ok;

/** The known wording keys that are not empty, trimmed. An empty key is absent (= the app default). */
export function buildTexts(texts: Record<TextKey, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of TEXT_KEYS) {
    const v = (texts[k] ?? '').trim();
    if (v) out[k] = v;
  }
  return out;
}

/**
 * Every path the header Save may write (`setDoc(..., { mergeFields })`). A save masks only the ones this admin changed
 * since the load (or the last save), plus updatedat — changedMergeFields:
 * - a value nobody touched here is never written back, so a stale tab can't revert another admin's change (the
 *   "Show in app" master included);
 * - wording is masked key by key: a cleared key is deleted (deleteField), so the app default comes back;
 * - nothing else on the doc is touched: unknown top-level fields, unknown `restore` sub-fields and unknown `texts` keys
 *   survive. The `restore` and `texts` maps are never written whole.
 */
export const SETTINGS_MERGE_FIELDS: readonly string[] = [
  'enabled', 'utcoffsetminutes', 'restore.enabled', 'restore.maxmisseddays', 'restore.permonth',
  'restoreanydayusers', ...TEXT_KEYS.map(k => `texts.${k}`), 'updatedat',
];

const cleanIds = (ids: string[]): string[] => {
  const out: string[] = [];
  for (const id of ids) {
    const s = (id ?? '').trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
};

/** The paths of SETTINGS_MERGE_FIELDS that differ between the loaded form and the one to save, then 'updatedat'. */
export function changedMergeFields(loaded: SettingsForm, next: SettingsForm): string[] {
  const out: string[] = [];
  if (loaded.enabled !== next.enabled) out.push('enabled');
  if (loaded.utcoffsetminutes !== next.utcoffsetminutes) out.push('utcoffsetminutes');
  if (loaded.restoreEnabled !== next.restoreEnabled) out.push('restore.enabled');
  if (loaded.maxmisseddays !== next.maxmisseddays && maxMissedValid(next.maxmisseddays)) out.push('restore.maxmisseddays');
  if (loaded.permonth !== next.permonth && perMonthValid(next.permonth)) out.push('restore.permonth');
  if (JSON.stringify(cleanIds(loaded.anyday)) !== JSON.stringify(cleanIds(next.anyday))) out.push('restoreanydayusers');
  for (const k of TEXT_KEYS) if ((loaded.texts[k] ?? '') !== (next.texts[k] ?? '')) out.push(`texts.${k}`);
  out.push('updatedat');
  return out;
}

/** The settings values (updatedat is added by the write). Leaves = SETTINGS_MERGE_FIELDS when every key has wording. */
export function settingsPayload(f: SettingsForm): Record<string, unknown> {
  return {
    enabled: f.enabled === true,
    utcoffsetminutes: f.utcoffsetminutes,
    restore: {
      enabled: f.restoreEnabled === true,
      maxmisseddays: f.maxmisseddays,
      permonth: f.permonth,
    },
    restoreanydayusers: cleanIds(f.anyday),
    texts: buildTexts(f.texts),
  };
}

export interface SettingsWrite {
  /** The mergeFields mask: the changed paths, then 'updatedat'. */
  fields: string[];
  /** The values (only the masked paths are written). */
  data: Record<string, unknown>;
  /** Wording keys emptied here: the write sends deleteField() for each (`texts.<key>` is in the mask). */
  cleared: TextKey[];
}

/** What the header Save writes: only what changed between `loaded` and `next`. */
export function settingsWrite(loaded: SettingsForm, next: SettingsForm): SettingsWrite {
  const fields = changedMergeFields(loaded, next);
  const data = settingsPayload(next);
  const texts = data['texts'] as Record<string, string>;
  const cleared = TEXT_KEYS.filter(k => fields.includes(`texts.${k}`) && !(k in texts));
  return { fields, data, cleared };
}

/**
 * The object writeSettings sends with `{ mergeFields: w.fields }`: the values, `del` (deleteField()) for each cleared
 * wording key, and `stamp` (serverTimestamp()) as updatedat. Sentinels come in as arguments so this stays pure.
 */
export function settingsWriteData(w: SettingsWrite, del: unknown, stamp: unknown): Record<string, unknown> {
  const texts: Record<string, unknown> = { ...(w.data['texts'] as Record<string, unknown>) };
  for (const k of w.cleared) texts[k] = del;
  return { ...w.data, texts, updatedat: stamp };
}

/** Compares two forms for "Unsaved changes". */
export function settingsFingerprint(f: SettingsForm): string {
  return JSON.stringify([
    f.enabled, f.utcoffsetminutes, f.restoreEnabled, f.maxmisseddays, f.permonth, f.anyday,
    TEXT_KEYS.map(k => f.texts[k] ?? ''),
  ]);
}

export function cloneForm(f: SettingsForm): SettingsForm {
  return { ...f, anyday: [...f.anyday], texts: { ...f.texts } };
}

// ─────────────────────────── time zone select ───────────────────────────

export interface ZoneOption { value: number; label: string; }

/** `UTC+05:30`. */
export function offsetLabel(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const a = Math.abs(minutes);
  return `UTC${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/** As drawn in mockup B. */
export const ZONE_OPTIONS: readonly ZoneOption[] = [
  { value: 300, label: 'UTC+05:00' },
  { value: 330, label: 'UTC+05:30 · India' },
  { value: 345, label: 'UTC+05:45' },
];

/** The drawn options, plus the stored value when it is none of them (so it is never changed silently). */
export function zoneOptions(current: number): ZoneOption[] {
  const list = [...ZONE_OPTIONS];
  if (Number.isInteger(current) && !list.some(o => o.value === current)) list.push({ value: current, label: offsetLabel(current) });
  return list.sort((a, b) => a.value - b.value);
}

// ─────────────────────────── restore any day: people ───────────────────────────

export interface Person { id: string; name: string; email: string; }

/** Name or email contains the search (case-insensitive); people already picked are left out. */
export function searchPeople(people: Person[], search: string, exclude: string[], limit = 8): Person[] {
  const q = search.trim().toLowerCase();
  if (!q) return [];
  const skip = new Set(exclude);
  const out: Person[] = [];
  for (const p of people) {
    if (skip.has(p.id)) continue;
    if (!(p.name.toLowerCase().includes(q) || p.email.toLowerCase().includes(q))) continue;
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}

/** A chip: the name and the email; the id only when the person is not found. */
export function chipFor(id: string, byId: Map<string, Person>): { main: string; sub: string } {
  const p = byId.get(id);
  if (!p || (!p.name && !p.email)) return { main: id, sub: '' };
  if (!p.name) return { main: p.email, sub: '' };
  return { main: p.name, sub: p.email };
}
