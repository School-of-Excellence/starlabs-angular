import { formatDate } from '@angular/common';

/**
 * WhatsApp messages that go out later (2026-12-22). WATI keeps the schedule; nothing is stored on our side (operator, 2026-12-22).
 * Scheduling and cancelling go through `workshopprogressmessage`, like every send; the list is read straight from WATI. Here is
 * every rule; the calls themselves are handed in (`WatiCalls`), so nothing here touches the network.
 */

/** A message that WATI will send at its time. */
export interface Waiting {
  id: string;
  name: string;
  at: Date;
  /** null: WATI's list does not say. */
  people: number | null;
}

export interface ScheduledRow extends Waiting {
  /** The broadcast's name in pieces, so a long one breaks after an underscore. */
  pieces: string[];
  when: string;
  who: string;
}

export interface MessageForLater {
  template: string;
  name: string;
  at: Date;
  params: { name: string; value: string }[];
  people: { profileid: string; name: string; phonenumber: string }[];
}

/** The function's answer. `state`: in WATI, out of it, or nobody knows (no answer from it or from WATI). */
export interface FunctionAnswer {
  state: 'in' | 'out' | 'unsure';
  reason: string;
  people?: number;
  leftoutcount?: number;
  made?: { id: string; name: string; people: number }[];
}

export interface WatiCalls {
  now(): Date;
  pause(ms: number): Promise<void>;
  /** Everything still waiting, fresh from WATI. Throws when that can't be read. */
  waiting(): Promise<Waiting[]>;
  schedule(message: MessageForLater): Promise<FunctionAnswer>;
  cancel(id: string): Promise<FunctionAnswer>;
}

/**
 * `ok` false: `reason` says why, in words for the person. `unsure`: some of it may be in WATI, so a second try could reach people
 * twice. `made`: what is in WATI now because of this.
 */
export interface ScheduleAnswer { ok: boolean; reason: string; unsure?: boolean; people: number; leftOut: number; made: Waiting[] }

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
export const LONGEST_NAME = 100;
/** WATI finds broadcasts by the day they were made. So no message may be made longer ahead than the list looks back. */
const DAYS_AHEAD = 30;
const PART = 200;   // people in one WATI broadcast; the function makes more of a longer list
const LOOK_AGAIN = [4_000, 10_000, 20_000];
const REMEMBER = 10 * MINUTE;   // how long WATI's list may be behind; after that it alone counts

// ── Times and names ──

const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const as = (d: Date, format: string) => formatDate(d, format, 'en-US');

/** "Tomorrow, 10:00 AM", "Sat, 26 Dec, 10:00 AM". */
export function sayWhen(at: Date, now: Date): string {
  const days = Math.round((day(at) - day(now)) / DAY);
  const date = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : as(at, at.getFullYear() === now.getFullYear() ? 'EEE, d MMM' : 'EEE, d MMM y');
  return `${date}, ${as(at, 'h:mm a')}`;
}

/** The values of the date and the time box, and back: always this computer's own time zone. */
export const dayValue = (at: Date) => as(at, 'yyyy-MM-dd');
export const timeValue = (at: Date) => as(at, 'HH:mm');
export const readWhen = (dayBox: string, timeBox: string) => new Date(`${dayBox}T${timeBox}`);

/** Tomorrow at 10, where the boxes start. */
export const tomorrowAtTen = (now: Date) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 10);

/** This evening while there is time, tomorrow morning, and the next Saturday that is neither. */
export function quickTimes(now: Date): { label: string; at: Date }[] {
  const on = (days: number, hour: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour);
  const saturday = (6 - now.getDay() + 7) % 7;
  return [on(0, 20), on(1, 10), on(saturday < 2 ? saturday + 7 : saturday, 10)]
    .filter(at => !timeProblem(at, now))
    .map(at => ({ at, label: sayWhen(at, now) }));
}

export function timeProblem(at: Date, now: Date): string {
  if (isNaN(at.getTime())) return 'Choose a date and a time.';
  if (at.getTime() - now.getTime() < 5 * MINUTE) return 'Choose a time at least 5 minutes from now.';
  return at.getTime() - now.getTime() > DAYS_AHEAD * DAY ? `Choose a time within ${DAYS_AHEAD} days.` : '';
}

/** The broadcast's name until someone types their own: "day_reminder – 23 Dec, 10:00 AM". */
export function broadcastName(template: string, at: Date): string {
  if (isNaN(at.getTime())) return template.slice(0, LONGEST_NAME);
  const time = ` – ${as(at, 'd MMM, h:mm a')}`;
  return template.slice(0, LONGEST_NAME - time.length) + time;
}

// ── The list ──

/** The days the list asks WATI for: whether it counts the day a broadcast was made or the day it goes out, all of ours are in it. */
export const listDays = (now: Date) => ({
  from: new Date(now.getTime() - (DAYS_AHEAD + 1) * DAY).toISOString(),
  to: new Date(now.getTime() + (DAYS_AHEAD + 1) * DAY).toISOString(),
});

/** WATI's time: UTC, also when it does not say so, and with any number of digits after the second. */
function watiTime(value: unknown): Date {
  const text = String(value ?? '').trim().replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1');
  return new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text}Z`);
}

/**
 * What of WATI's broadcasts is still to come. WATI does not document its status words, so a time that has not come decides, and only a word that
 * clearly says "not any more" takes a broadcast out.
 */
export function stillWaiting(broadcasts: any[], now: Date): Waiting[] {
  return broadcasts.flatMap((b): Waiting[] => {
    const at = watiTime(b?.scheduled_at), id = String(b?.id ?? '');
    if (!id || !(at.getTime() > now.getTime()) || /cancel|delet|stop|fail|reject|terminat|draft/i.test(String(b.status ?? ''))) return [];
    return [{ id, name: String(b.name ?? ''), at, people: null }];
  });
}

/** The same message: WATI may know it under another id than the one it answered with. */
export const sameMessage = (a: { name: string; at: Date }, b: { name: string; at: Date }) =>
  a.name.trim() === b.name.trim() && Math.floor(a.at.getTime() / MINUTE) === Math.floor(b.at.getTime() / MINUTE);

const tidy = (name: string) => name.replace(/\s+/g, ' ').trim();

/** Is this message in the list already, whole or in the parts the function makes of a long one ("Reminder (1 of 3)", cut to fit)? */
const alreadyIn = (waiting: Waiting[], { name, at }: { name: string; at: Date }) => waiting.some(w => {
  const part = / \(\d+ of \d+\)$/.exec(w.name)?.[0] ?? '';
  return sameMessage(w, { name, at }) || (!!part && sameMessage(w, { name: name.slice(0, LONGEST_NAME - part.length).trimEnd() + part, at }));
});

const people = (count: number) => `${count} ${count === 1 ? 'person' : 'people'}`;

/** The list, soonest first. A message leaves it at its time. */
export function scheduledRows(waiting: Waiting[], now: Date): ScheduledRow[] {
  return waiting.filter(w => w.at.getTime() > now.getTime())
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map(w => ({ ...w, pieces: w.name.match(/[^_]*_|[^_]+$/g) ?? [w.name], when: sayWhen(w.at, now), who: w.people ? people(w.people) : '' }));
}

// ── What was done from here ──

/** WATI's list can be behind. What was done from this page is remembered for a while, then the list alone counts. */
export class RecentlyDone {
  private added: (Waiting & { until: number })[] = [];
  private cancelled: { id: string; name: string; at: Date; byName: boolean; until: number }[] = [];
  private underway: { name: string; at: Date; until: number }[] = [];
  /** Every id WATI's list has shown. */
  private readonly listed = new Set<string>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  isListed(id: string): boolean { return this.listed.has(id); }

  /**
   * Before a message is handed over. False: the same one is on its way, or its answer was lost a moment ago, so WATI's list can't tell
   * yet whether it is in.
   */
  begin(message: { name: string; at: Date }): boolean {
    this.forget();
    const one = { name: tidy(message.name), at: message.at };
    if (this.underway.some(u => sameMessage(u, one))) return false;
    // It may be the one that was just cancelled, made again: from here on that name must not hide anything.
    this.cancelled = this.cancelled.filter(c => !(c.byName && sameMessage(c, one)));
    this.underway.push({ ...one, until: Infinity });
    return true;
  }

  end(message: { name: string; at: Date }, answer: ScheduleAnswer): void {
    const one = { name: tidy(message.name), at: message.at }, until = this.now().getTime() + REMEMBER;
    this.underway = this.underway.filter(u => !sameMessage(u, one));
    if (answer.unsure && !answer.made.length) this.underway.push({ ...one, until });
    this.added.push(...answer.made.map(m => ({ ...m, until })));
  }

  cancel(message: Waiting): void {
    this.added = this.added.filter(a => a.id !== message.id);
    // By name only while WATI's list has not shown it: the list may know it under another id.
    this.cancelled.push({ id: message.id, name: message.name, at: message.at, byName: !this.isListed(message.id), until: this.now().getTime() + REMEMBER });
  }

  /** WATI's list, with what it does not know yet. */
  merge(inWati: Waiting[]): Waiting[] {
    this.forget();
    inWati.forEach(w => this.listed.add(w.id));
    const known = (a: Waiting) => inWati.find(w => w.id === a.id || sameMessage(w, a));
    const shown = inWati.filter(w => !this.cancelled.some(c => c.id === w.id || (c.byName && sameMessage(c, w))))
      .map(w => ({ ...w, people: w.people ?? this.added.find(a => a.id === w.id || sameMessage(a, w))?.people ?? null }));
    this.added = this.added.filter(a => !known(a));
    return [...shown, ...this.added.map(({ until, ...a }) => a)];
  }

  private forget(): void {
    const now = this.now().getTime(), fresh = (x: { until: number }) => x.until > now;
    this.added = this.added.filter(fresh);
    this.cancelled = this.cancelled.filter(fresh);
    this.underway = this.underway.filter(fresh);
  }
}

// ── Scheduling and cancelling ──

/** Hands a message over: everyone in it, or nobody. */
export async function scheduleMessage(message: MessageForLater, wati: WatiCalls): Promise<ScheduleAnswer> {
  const no = (reason: string): ScheduleAnswer => ({ ok: false, reason, people: 0, leftOut: 0, made: [] });
  const name = tidy(message.name), { at } = message;
  if (!name) return no('Give the broadcast a name.');
  const wrong = timeProblem(at, wati.now());
  if (wrong) return no(wrong);
  // Asked first, so that the same message can't go in twice: a second press after a lost answer, or two people with the same idea.
  let waiting: Waiting[];
  try { waiting = await wati.waiting(); } catch { return no("WATI's list could not be read, so nothing was scheduled. Try again."); }
  if (alreadyIn(waiting, { name, at })) return no('A message with this broadcast name is already scheduled for this time. Look under Scheduled, or give this one another name.');

  const answer = await wati.schedule({ ...message, name });
  const made = (answer.made ?? []).map(m => ({ ...m, at })), leftOut = answer.leftoutcount ?? 0;
  if (answer.state === 'in') return { ok: true, reason: '', people: answer.people ?? 0, leftOut, made };
  if (answer.state === 'out') return no(answer.reason);
  if (made.length) return { ok: false, reason: answer.reason, unsure: true, people: answer.people ?? 0, leftOut, made };
  // The answer was lost: WATI may have it all the same.
  const found = message.people.length <= PART ? await lookFor({ name, at }, wati) : undefined;
  if (!found) return { ...no('No answer from WATI, so it may still go out. Look under Scheduled in a few minutes before you try again.'), unsure: true };
  const count = message.people.length - leftOut;
  return { ok: true, reason: '', people: count, leftOut, made: [{ ...found, people: count }] };
}

async function lookFor(message: { name: string; at: Date }, wati: WatiCalls): Promise<Waiting | undefined> {
  for (const wait of LOOK_AGAIN) {
    await wati.pause(wait);
    const found = await wati.waiting().then(all => all.find(w => sameMessage(w, message)), () => undefined);
    if (found) return found;
  }
  return undefined;
}

/** Takes one message out of WATI. `listed`: it came from WATI's own list, so its absence there means something. */
export async function cancelMessage(message: Waiting, listed: boolean, wati: WatiCalls): Promise<{ ok: boolean; reason: string }> {
  if (message.at.getTime() - wati.now().getTime() < MINUTE) return { ok: false, reason: 'It goes out in less than a minute: too late to cancel.' };
  const { state, reason } = await wati.cancel(message.id);
  if (state === 'out') return { ok: true, reason: '' };
  // Refused, or no answer. If WATI does not list it any more, it is cancelled: by this call, or by someone else.
  const gone = listed && await wati.waiting().then(all => !all.some(w => w.id === message.id), () => false);
  // Not in the list because its time came meanwhile is not the same as cancelled.
  if (message.at.getTime() <= wati.now().getTime()) return { ok: false, reason: 'Its time came before WATI confirmed the cancelling, so it has most likely gone out.' };
  if (gone) return { ok: true, reason: '' };
  return { ok: false, reason: state === 'in' ? `Not cancelled, so it still goes out. ${reason}`.trim() : 'No answer from WATI, so it may still go out. Look again in a minute.' };
}
