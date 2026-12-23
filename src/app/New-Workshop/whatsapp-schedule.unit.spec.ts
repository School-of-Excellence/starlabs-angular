import {
  broadcastName, cancelMessage, FunctionAnswer, listDays, MessageForLater, quickTimes, readWhen, RecentlyDone, sayWhen, scheduledRows, scheduleMessage, stillWaiting, timeProblem,
  Waiting, WatiCalls,
} from './whatsapp-schedule';

// Tuesday 22 Dec 2026, 18:15, wherever this runs
const NOW = new Date(2026, 11, 22, 18, 15);
const on = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
const someone = (n: number) => Array.from({ length: n }, (_, i) => ({ profileid: `p${i}`, name: `Person ${i}`, phonenumber: `+9190000${10000 + i}` }));

/** A made-up function and WATI: `list` is what WATI really has. */
function world() {
  let n = 0;
  const w = {
    now: NOW, list: [] as Waiting[], sent: [] as MessageForLater[], cancelled: [] as string[], paused: 0,
    onSchedule: (m: MessageForLater): FunctionAnswer => {
      const id = `w${++n}`;
      w.list.push({ id, name: m.name, at: m.at, people: null });
      return { state: 'in', reason: '', people: m.people.length - 1, leftoutcount: 1, made: [{ id, name: m.name, people: m.people.length - 1 }] };
    },
    onCancel: (id: string): FunctionAnswer => { w.list = w.list.filter(m => m.id !== id); return { state: 'out', reason: '' }; },
    onList: () => w.list,
  };
  const calls: WatiCalls = {
    now: () => w.now,
    pause: async () => { w.paused++; },
    waiting: async () => [...w.onList()],
    schedule: async m => { w.sent.push(m); return w.onSchedule(m); },
    cancel: async id => { w.cancelled.push(id); return w.onCancel(id); },
  };
  const go = (more: Partial<MessageForLater> = {}) => scheduleMessage({
    template: 'day_reminder', name: 'Reminder', at: on(23, 10), params: [{ name: 'name', value: 'Hi {{name}}' }], people: someone(3), ...more,
  }, calls);
  return Object.assign(w, { calls, go });
}
const broken = () => { throw new Error('down'); };
const silent = (): FunctionAnswer => ({ state: 'unsure', reason: '' });

describe('whatsapp-schedule', () => {
  it('says a time the way people do', () => {
    expect(sayWhen(on(22, 20), NOW)).toBe('Today, 8:00 PM');
    expect(sayWhen(on(23, 0, 5), NOW)).toBe('Tomorrow, 12:05 AM');
    expect(sayWhen(on(26, 10), NOW)).toBe('Sat, 26 Dec, 10:00 AM');
    expect(sayWhen(new Date(2027, 0, 2, 9), NOW)).toBe('Sat, 2 Jan 2027, 9:00 AM');
  });

  it('offers only times that can still be chosen, and never the same day twice', () => {
    const labels = (now: Date) => quickTimes(now).map(q => q.label);
    expect(labels(NOW)).toEqual(['Today, 8:00 PM', 'Tomorrow, 10:00 AM', 'Sat, 26 Dec, 10:00 AM']);
    expect(labels(on(22, 19, 57))).toEqual(['Tomorrow, 10:00 AM', 'Sat, 26 Dec, 10:00 AM']);
    expect(labels(on(25, 9))).toEqual(['Today, 8:00 PM', 'Tomorrow, 10:00 AM', 'Sat, 2 Jan 2027, 10:00 AM']);   // tomorrow is Saturday
  });

  it('[NEGATIVE CONTROL] refuses no time, a time too close and one the list would not find again', () => {
    expect(timeProblem(readWhen('', '10:00'), NOW)).toBe('Choose a date and a time.');
    expect(timeProblem(on(22, 18, 19), NOW)).toContain('at least 5 minutes');
    expect(timeProblem(on(21, 10), NOW)).toContain('at least 5 minutes');
    expect(timeProblem(new Date(2027, 0, 22, 10), NOW)).toContain('within 30 days');
    expect(timeProblem(new Date(2027, 0, 21, 10), NOW)).toBe('');
    expect(timeProblem(on(22, 18, 20), NOW)).toBe('');
    const { from, to } = listDays(NOW);
    expect(Date.parse(to) - Date.parse(from)).toBe(62 * 24 * 60 * 60_000);
  });

  it('the broadcast name carries the time and fits', () => {
    expect(broadcastName('day_reminder', on(23, 10))).toBe('day_reminder – 23 Dec, 10:00 AM');
    const long = broadcastName('x'.repeat(120), on(23, 10));
    expect(long.length).toBe(100);
    expect(long).toContain('23 Dec, 10:00 AM');
  });

  it("reads WATI's list: only what is still to come", () => {
    const now = new Date('2026-12-22T12:00:00Z');
    const b = (id: string, scheduled_at: any, status: any = 'Scheduled') => ({ id, name: id, scheduled_at, status });
    const found = stillWaiting([
      b('a', '2026-12-23T04:30:00Z'), b('b', '2026-12-23T04:30:00.1234567Z'), b('c', '2026-12-23 04:30:00'), b('d', '2026-12-23T10:00:00+05:30'), b('e', '2026-12-23T04:30:00Z', undefined),
      // [NEGATIVE CONTROL]
      b('past', '2026-12-22T11:59:00Z'), b('now', null, 'Completed'), b('x', '', 'Scheduled'), b('gone', '2026-12-23T04:30:00Z', 'Cancelled'), b('', '2026-12-23T04:30:00Z'), null, b('year1', '0001-01-01T00:00:00'),
    ], now);
    expect(found.map(f => f.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    for (const f of found) expect(f.at.toISOString().slice(0, 16)).toBe('2026-12-23T04:30');
  });

  it('the list: soonest first, how many people when that is known; a message leaves it at its time', () => {
    const all = [{ id: 'late', name: 'b', at: on(25, 10), people: null }, { id: 'soon', name: 'day_one', at: on(23, 10), people: 1 }];
    const rows = scheduledRows(all, NOW);
    expect(rows.map(r => [r.id, r.when, r.who])).toEqual([['soon', 'Tomorrow, 10:00 AM', '1 person'], ['late', 'Fri, 25 Dec, 10:00 AM', '']]);
    expect(rows[0].pieces).toEqual(['day_', 'one']);
    expect(scheduledRows(all, on(23, 10)).map(r => r.id)).toEqual(['late']);
  });
});

describe('whatsapp-schedule: handing a message over', () => {
  it('hands over the message with a tidy name, and says how many get it', async () => {
    const w = world();
    expect(await w.go({ name: '  Day   one ' })).toEqual({ ok: true, reason: '', people: 2, leftOut: 1, made: [{ id: 'w1', name: 'Day one', at: on(23, 10), people: 2 }] });
    expect(w.sent.length).toBe(1);
    expect(w.sent[0]).toEqual(jasmine.objectContaining({ template: 'day_reminder', name: 'Day one', at: on(23, 10) }));
    expect(w.sent[0].people.length).toBe(3);
  });

  it("[NEGATIVE CONTROL] nothing is handed over for a bad time or name, nor when WATI's list can't be read", async () => {
    const w = world();
    for (const more of [{ at: on(21, 10) }, { at: on(22, 18, 17) }, { at: new Date(NaN) }, { at: new Date(2027, 5, 1) }, { name: '  ' }]) expect((await w.go(more)).ok).toBe(false);
    w.onList = broken;
    expect((await w.go()).reason).toContain('nothing was scheduled');
    expect(w.sent).toEqual([]);
  });

  it('the same name for the same time goes in once, also when it is there in parts; another name or time is another message', async () => {
    const w = world();
    await w.go();
    expect((await w.go()).reason).toContain('already scheduled');
    expect(w.sent.length).toBe(1);
    expect((await w.go({ name: 'Second' })).ok).toBe(true);
    expect((await w.go({ at: on(23, 11) })).ok).toBe(true);

    const long = 'x'.repeat(100);
    w.list = [{ id: 'p', name: 'Third (2 of 3)', at: on(23, 10), people: null }, { id: 'q', name: 'x'.repeat(91) + ' (1 of 3)', at: on(23, 10), people: null }];
    expect((await w.go({ name: 'Third' })).reason).toContain('already scheduled');
    expect((await w.go({ name: long })).reason).toContain('already scheduled');
    expect((await w.go({ name: 'Thir' })).ok).toBe(true);
  });

  it('refused: the reason, and nothing is in', async () => {
    const w = world();
    w.onSchedule = () => ({ state: 'out', reason: 'Insufficient credits.', made: [] });
    expect(await w.go()).toEqual({ ok: false, reason: 'Insufficient credits.', people: 0, leftOut: 0, made: [] });
  });

  it('no answer, but WATI has it: found in the list, scheduled', async () => {
    const w = world(), ok = w.onSchedule;
    w.onSchedule = m => { ok(m); return silent(); };
    expect(await w.go()).toEqual(jasmine.objectContaining({ ok: true, people: 3 }));
    expect(w.sent.length).toBe(1);
  });

  it('no answer and not in the list: nobody knows, and it says so', async () => {
    const w = world();
    w.onSchedule = silent;
    expect(await w.go()).toEqual(jasmine.objectContaining({ ok: false, unsure: true, made: [] }));
    expect(w.paused).toBe(3);
    // more than one part: a part in the list would not mean all of it is
    expect((await w.go({ people: someone(201) })).unsure).toBe(true);
    expect(w.paused).toBe(3);
    expect(w.sent.length).toBe(2);
  });

  it('a part that could not be taken out again: its reason, and it is shown', async () => {
    const w = world();
    w.onSchedule = () => ({ state: 'unsure', reason: '200 people may still get it.', people: 200, made: [{ id: 'a', name: 'Reminder (1 of 3)', people: 200 }] });
    expect(await w.go({ people: someone(450) })).toEqual({ ok: false, unsure: true, reason: '200 people may still get it.', people: 200, leftOut: 0, made: [{ id: 'a', name: 'Reminder (1 of 3)', at: on(23, 10), people: 200 }] });
  });
});

describe('whatsapp-schedule: cancelling', () => {
  const message = { id: 'w1', name: 'Reminder', at: on(23, 10), people: 3 };
  const no = (): FunctionAnswer => ({ state: 'in', reason: 'Broadcast not found.' });

  it('cancelled when WATI says so', async () => {
    const w = world();
    w.list = [message];
    expect(await cancelMessage(message, true, w.calls)).toEqual({ ok: true, reason: '' });
    expect(w.cancelled).toEqual(['w1']);
  });

  it('[NEGATIVE CONTROL] refused or no answer while WATI still lists it: still on, and said so', async () => {
    const w = world();
    w.list = [message];
    w.onCancel = no;
    expect((await cancelMessage(message, true, w.calls)).reason).toBe('Not cancelled, so it still goes out. Broadcast not found.');
    w.onCancel = silent;
    expect((await cancelMessage(message, true, w.calls)).reason).toContain('may still go out');
    w.onList = broken;
    expect((await cancelMessage(message, true, w.calls)).ok).toBe(false);
  });

  it('refused because it is gone already: cancelled, but only if WATI had listed it', async () => {
    const w = world();
    for (const answer of [no, silent]) {
      w.onCancel = answer;
      expect((await cancelMessage(message, true, w.calls)).ok).toBe(true);
      expect((await cancelMessage(message, false, w.calls)).ok).toBe(false);
    }
  });

  it('gone from the list because its time came is not cancelled', async () => {
    const w = world();
    w.now = new Date(on(23, 10).getTime() - 70_000);
    w.onCancel = () => { w.now = on(23, 10); return silent(); };
    const said = await cancelMessage(message, true, w.calls);
    expect(said.ok).toBe(false);
    expect(said.reason).toContain('most likely gone out');
  });

  it('not in the last minute', async () => {
    const w = world();
    w.now = new Date(on(23, 10).getTime() - 59_000);
    expect((await cancelMessage(message, true, w.calls)).reason).toContain('too late');
    expect(w.cancelled).toEqual([]);
  });
});

describe('whatsapp-schedule: what was done from this page', () => {
  const N = { name: 'Reminder', at: on(23, 10) }, waiting = (id: string, more: Partial<Waiting> = {}): Waiting => ({ id, ...N, people: null, ...more });
  const in_ = (id: string) => ({ ok: true, reason: '', people: 3, leftOut: 0, made: [waiting(id, { people: 3 })] });
  const lost = { ok: false, reason: 'x', unsure: true, people: 0, leftOut: 0, made: [] };
  const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
  let now = NOW, done = new RecentlyDone(() => now);
  const ids = (list: Waiting[]) => done.merge(list).map(w => w.id);
  beforeEach(() => { now = NOW; done = new RecentlyDone(() => now); });

  it('the same message is not handed over while it is on its way, nor right after a lost answer', () => {
    expect(done.begin(N)).toBe(true);
    expect(done.begin({ ...N, name: ' Reminder ' })).toBe(false);
    expect(done.begin({ ...N, name: 'Other' })).toBe(true);
    done.end(N, lost);
    expect(done.begin(N)).toBe(false);
    now = later(11);
    expect(done.begin(N)).toBe(true);
    done.end(N, { ok: false, reason: 'refused', people: 0, leftOut: 0, made: [] });
    expect(done.begin(N)).toBe(true);
  });

  it("a new message shows before WATI lists it, once, and after a while WATI's list alone counts", () => {
    done.begin(N);
    done.end(N, in_('v1'));
    expect(ids([])).toEqual(['v1']);
    expect(done.merge([waiting('v3')])).toEqual([waiting('v3', { people: 3 })]);   // caught up, under its own id
    expect(ids([])).toEqual([]);
    done.begin(N);
    done.end(N, in_('v2'));
    now = later(11);
    expect(ids([])).toEqual([]);   // cancelled by someone else meanwhile
  });

  it('a cancelled message is hidden while the list is behind, by its id or, never listed, by its name', () => {
    ids([waiting('a')]);
    done.cancel(waiting('a'));
    expect(ids([waiting('a')])).toEqual([]);
    expect(ids([waiting('a'), waiting('b')])).toEqual(['b']);   // [NEGATIVE CONTROL] a colleague's of the same name stays
    done.begin(N);
    done.end(N, in_('v1'));
    ids([waiting('b')]);
    now = later(11);
    expect(ids([waiting('a')])).toEqual(['a']);   // WATI still has it: it was not cancelled after all
  });

  it('cancelled and made again, the answer lost: the new one is seen', () => {
    done.begin(N);
    done.end(N, in_('v1'));
    done.cancel(waiting('v1'));
    expect(ids([waiting('v3')])).toEqual([]);
    expect(done.begin(N)).toBe(true);
    expect(ids([waiting('v4')])).toEqual(['v4']);
  });
});
