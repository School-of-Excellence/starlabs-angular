// Communication Calendar — the rules (2026-12-21; plan specs/plans/2026-12-21-communication-calendar.md). Pure: no
// Angular, no Firestore. The reads and writes are in communication-calendar.data.ts.
//
// One doc per BLOCK in `workshopcommunicationcalendar`: { date: 'YYYY-MM-DD', category: <category id>, time: 'HH:MM' | '',
// messages: [{ title, text }], notes, workshopid: <workshopconfiguration id> | '', order }. A day may hold several blocks of one category (three Watis). It lists them by
// time (24 h, the wall clock; '' = none, last); `order`, as added, decides between two of one category at the same time.
// title '' = not named, the dialog shows "Message N".
// The categories are one doc, classify/communicationcategories: { categories: [{ id, name }] }.
// A day keeps the category's ID, so a rename shows everywhere at once. Store only: nothing here is ever sent.
import {
  MonthRef, dayKey, formatDayShort, isRealDay, monthGrid,
} from '../eiflix-daily-question/eiflix-daily-question.model';

export const CALENDAR_COLLECTION = 'workshopcommunicationcalendar';
export const CATEGORIES_COLLECTION = 'classify';
export const CATEGORIES_DOC = 'communicationcategories';

export interface Category { id: string; name: string; }
export interface Message { title: string; text: string; }
export interface Content { messages: Message[]; notes: string; time: string; workshopid: string; }
export interface DayEntry extends Content { id: string; date: string; category: string; order: number; }

/** Used until the categories doc exists. Fixed ids: two admins on the first run get the same ones. */
export const STARTER_CATEGORIES: readonly Category[] = [
  { id: 'notification', name: 'Notification' },
  { id: 'wati', name: 'Wati' },
  { id: 'email', name: 'Email' },
];

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/** The stored list; null (no doc yet) = the starters. Rows without an id or a name, and repeated ids, are left out. */
export function parseCategories(data: unknown): Category[] {
  if (data === null || data === undefined) return STARTER_CATEGORIES.map(c => ({ ...c }));
  const list = rec(data)['categories'];
  const seen = new Set<string>();
  const out: Category[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const id = text(rec(raw)['id']);
    const name = text(rec(raw)['name']);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
  }
  return out;
}

/** Trimmed; one with no name and no text is dropped. A plain string (the first version of this screen) is a text without a name. */
export const cleanMessages = (v: unknown): Message[] => (Array.isArray(v) ? v : [])
  .map(m => (typeof m === 'string' ? { title: '', text: text(m) } : { title: text(rec(m)['title']), text: text(rec(m)['text']) }))
  .filter(m => m.title || m.text);

/** What an admin wrote in a block; of a doc that does not exist (null): nothing. */
export function contentOf(data: unknown): Content {
  const d = rec(data);
  const time = text(d['time']);
  return {
    messages: cleanMessages(d['messages']), notes: text(d['notes']), time: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : '', workshopid: text(d['workshopid']),
  };
}

/** A workshop alone is nothing written: with a filter on, a new block has one from the start. */
export const isEmpty = (c: Content): boolean => !c.messages.length && !c.notes && !c.time;

/** '09:30' → '9:30 AM'; '' stays ''. */
export function clockOf(time: string): string {
  const [h, m] = time.split(':');
  return time ? `${+h % 12 || 12}:${m} ${+h < 12 ? 'AM' : 'PM'}` : '';
}

export const sameContent = (a: Content, b: Content): boolean =>
  a.notes === b.notes && a.time === b.time && a.workshopid === b.workshopid && a.messages.length === b.messages.length
  && a.messages.every((m, i) => m.title === b.messages[i].title && m.text === b.messages[i].text);

export function parseEntry(id: string, data: unknown): DayEntry | null {
  const d = rec(data);
  const date = d['date'];
  const category = text(d['category']);
  const content = contentOf(d);
  const order = Number.isFinite(d['order']) ? (d['order'] as number) : 0;      // docs from before blocks could repeat have none
  return isRealDay(date) && category && !isEmpty(content) ? { id, date, category, order, ...content } : null;
}

// ─────────────────────────── categories ───────────────────────────

const TONES = 6;

/** 1..6 by the place in the list; 0 for a category that is no longer in it. */
export function toneOf(categories: readonly Category[], id: string): number {
  const i = categories.findIndex(c => c.id === id);
  return i < 0 ? 0 : (i % TONES) + 1;
}

export const nameOf = (categories: readonly Category[], id: string): string =>
  categories.find(c => c.id === id)?.name ?? 'Removed category';

interface Placed { id: string; category: string; order: number; time: string; }

/** By time, the ones without a time last; then in the order of the category list (removed ones last), then as added. */
function inDayOrder(categories: readonly Category[]) {
  const at = new Map(categories.map((c, i) => [c.id, i]));
  const pos = (id: string) => at.get(id) ?? categories.length;
  return (a: Placed, b: Placed) => +!a.time - +!b.time || a.time.localeCompare(b.time)
    || pos(a.category) - pos(b.category) || a.category.localeCompare(b.category) || a.order - b.order || a.id.localeCompare(b.id);
}

export type CategoriesError = '' | 'none' | 'blank' | 'duplicate';

export function checkCategories(draft: readonly Category[]): CategoriesError {
  if (!draft.length) return 'none';
  const names = draft.map(c => c.name.trim().toLowerCase());
  if (names.some(n => !n)) return 'blank';
  return new Set(names).size < names.length ? 'duplicate' : '';
}

export function categoriesChanged(loaded: readonly Category[], draft: readonly Category[]): boolean {
  return loaded.length !== draft.length || loaded.some((c, i) => c.id !== draft[i].id || c.name !== draft[i].name.trim());
}

/**
 * This admin's changes put onto the list as it is stored NOW: a category another admin added or renamed since the
 * dialog opened stays. Ids never change; unknown fields on a row survive.
 */
export function mergeCategories(stored: readonly unknown[], loaded: readonly Category[], draft: readonly Category[]): Array<Record<string, unknown>> {
  const before = new Map(loaded.map(c => [c.id, c.name]));
  const now = new Map(draft.map(c => [c.id, c.name.trim()]));
  const out: Array<Record<string, unknown>> = [];
  const kept = new Set<string>();
  for (const raw of stored) {
    const id = text(rec(raw)['id']);
    if (before.has(id) && !now.has(id)) continue;                       // removed here
    const renamed = now.has(id) && now.get(id) !== before.get(id);
    out.push(renamed ? { ...rec(raw), name: now.get(id) } : { ...rec(raw) });
    kept.add(id);
  }
  for (const c of draft) if (!before.has(c.id) && !kept.has(c.id)) out.push({ id: c.id, name: c.name.trim() });
  return out;
}

// ─────────────────────────── workshops and filters ───────────────────────────

/** One row of a dropdown (communication-picker); `hint`: a second line. */
export interface Option { id: string; name: string; hint?: string; }

/** The filter "No workshop"; '' is no filter. */
export const NO_WORKSHOP = '-';
export const passes = (filter: string, id: string): boolean => !filter || id === (filter === NO_WORKSHOP ? '' : filter);

export interface WorkshopRow { id: string; title: unknown; start: number | null; evergreen: boolean; }

/** By title; two with the same title (a repeated or copied workshop) newest first, told apart by the date below the title. */
export function workshopOptions(rows: readonly WorkshopRow[]): Option[] {
  return rows.map(r => ({ ...r, name: text(r.title) || 'Untitled workshop' }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || (b.start ?? 0) - (a.start ?? 0) || a.id.localeCompare(b.id))
    .map(r => ({
      id: r.id, name: r.name,
      hint: r.evergreen ? 'Evergreen' : r.start === null ? '' : formatDayShort(dayKey(r.start, -new Date(r.start).getTimezoneOffset())),
    }));
}

/** Every word typed is somewhere in the name or the hint, in any order. */
export function findOptions(options: readonly Option[], find: string): Option[] {
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  return options.filter(o => { const t = `${o.name} ${o.hint ?? ''}`.toLowerCase(); return words.every(w => t.includes(w)); });
}

// ─────────────────────────── the month ───────────────────────────

export interface DayItem { id: string; name: string; tone: number; time: string; count: number; preview: string; workshopid: string; }

export interface CalendarDay {
  key: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  isPast: boolean;
  items: DayItem[];
}

/** The first line of what the block says: its first message, else that one's name, else the notes. */
const previewOf = (e: Content): string => (e.messages[0]?.text || e.messages[0]?.title || e.notes).split('\n')[0];

export function buildMonth(ref: MonthRef, today: string, entries: readonly DayEntry[], categories: readonly Category[]): CalendarDay[] {
  const order = inDayOrder(categories);
  return monthGrid(ref).map(g => ({
    key: g.key,
    day: g.day,
    inMonth: g.inMonth,
    isToday: g.inMonth && g.key === today,
    isPast: g.inMonth && g.key < today,
    items: !g.inMonth ? [] : entries.filter(e => e.date === g.key).sort(order).map(e => ({
      id: e.id,
      name: nameOf(categories, e.category),
      tone: toneOf(categories, e.category),
      time: clockOf(e.time),
      count: e.messages.length,
      preview: previewOf(e),
      workshopid: e.workshopid,
    })),
  }));
}

// ─────────────────────────── the day dialog ───────────────────────────

/** title null = not named (the default shows); '' only while the name is being typed. */
export interface DraftMessage { title: string | null; text: string; }
export interface Section { id: string; category: string; order: number; messages: DraftMessage[]; notes: string; time: string; workshopid: string; }

export const newMessage = (): DraftMessage => ({ title: null, text: '' });

/** The name of a message nobody named. */
export const defaultTitle = (s: Section, i: number): string => (s.messages.length > 1 ? `Message ${i + 1}` : 'Message');

/** What the name becomes when its field is left: blank, or the default itself, is no name. */
export function settleTitle(s: Section, i: number): string | null {
  const t = text(s.messages[i].title);
  return !t || t === defaultTitle(s, i) ? null : t;
}

export const sectionsFrom = (entries: readonly DayEntry[], categories: readonly Category[]): Section[] =>
  [...entries].sort(inDayOrder(categories)).map(e => ({
    id: e.id, category: e.category, order: e.order, messages: e.messages.map(m => ({ title: m.title || null, text: m.text })), notes: e.notes, time: e.time,
    workshopid: e.workshopid,
  }));

/** A new block, after the day's others of the same category. */
export const newSection = (id: string, category: string, sections: readonly Section[], workshopid = ''): Section => ({
  id, category, order: 1 + Math.max(-1, ...sections.filter(s => s.category === category).map(s => s.order)), messages: [newMessage()], notes: '', time: '', workshopid,
});

export interface DayPlan { set: DayEntry[]; remove: string[]; }

/** Only what changed. A block removed from the day, or left with nothing written, loses its doc. */
export function planDay(date: string, loaded: readonly DayEntry[], sections: readonly Section[]): DayPlan {
  const set: DayEntry[] = [];
  const keep = new Set<string>();
  for (const s of sections) {
    const content = contentOf(s);
    if (isEmpty(content)) continue;
    keep.add(s.id);
    const old = loaded.find(e => e.id === s.id);
    if (!old || !sameContent(old, content)) set.push({ id: s.id, date, category: s.category, order: s.order, ...content });
  }
  return { set, remove: loaded.filter(e => !keep.has(e.id)).map(e => e.id) };
}

/** `named`: the title is the admin's own, not the "Message N" shown for one nobody named. */
export interface ViewMessage extends Message { named: boolean; }
export interface ViewBlock { id: string; category: string; workshopid: string; name: string; tone: number; time: string; messages: ViewMessage[]; notes: string; }

/** The day to read: what a save would store, by time. A lone message without a name has no heading. */
export function viewOf(date: string, sections: readonly Section[], categories: readonly Category[]): ViewBlock[] {
  return planDay(date, [], sections).set.sort(inDayOrder(categories)).map(e => ({
    id: e.id, category: e.category, workshopid: e.workshopid, name: nameOf(categories, e.category), tone: toneOf(categories, e.category), time: clockOf(e.time),
    notes: e.notes,
    messages: e.messages.map((m, i) => ({ title: m.title || (e.messages.length > 1 ? `Message ${i + 1}` : ''), text: m.text, named: !!m.title })),
  }));
}

export const planIsEmpty = (p: DayPlan): boolean => !p.set.length && !p.remove.length;

export function applyPlan(entries: readonly DayEntry[], p: DayPlan): DayEntry[] {
  const gone = new Set([...p.remove, ...p.set.map(e => e.id)]);
  return [...entries.filter(e => !gone.has(e.id)), ...p.set];
}
