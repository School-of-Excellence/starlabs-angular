import {
  Category, DayEntry, NO_WORKSHOP, STARTER_CATEGORIES, applyPlan, buildMonth, categoriesChanged, checkCategories, clockOf, findOptions,
  mergeCategories, nameOf, newMessage, newSection, parseCategories, parseEntry, passes, planDay, planIsEmpty, sectionsFrom, settleTitle, defaultTitle, toneOf, viewOf, workshopOptions,
} from './communication-calendar.model';

const CATS: Category[] = [{ id: 'n', name: 'Notification' }, { id: 'w', name: 'Wati' }, { id: 'e', name: 'Email' }];
const msg = (text: string, title = '') => ({ title, text });
const entryId = (date: string, category: string): string => `${date}_${category}`;
const entry = (date: string, category: string, ...messages: string[]): DayEntry =>
  ({ id: entryId(date, category), date, category, order: 0, messages: messages.map(m => msg(m)), notes: '', time: '', workshopid: '' });

describe('communication calendar model', () => {
  it('no categories doc → the starters; bad and repeated rows are left out', () => {
    expect(parseCategories(null)).toEqual([...STARTER_CATEGORIES]);
    expect(parseCategories({})).toEqual([]);
    expect(parseCategories({ categories: [{ id: 'a', name: ' A ' }, { id: 'a', name: 'B' }, { id: '', name: 'C' }, { id: 'd' }, null] }))
      .toEqual([{ id: 'a', name: 'A' }]);
  });

  it('an entry needs a real day, a category and something written', () => {
    expect(parseEntry('x', { date: '2026-12-22', category: 'n', messages: [msg(' a ', ' Morning '), msg(''), {}, null, msg('b\nc')] }))
      .toEqual({ id: 'x', date: '2026-12-22', category: 'n', order: 0, messages: [msg('a', 'Morning'), msg('b\nc')], notes: '', time: '', workshopid: '' });
    expect(parseEntry('x', { date: '2026-12-22', category: 'n', order: 2, notes: ' call first ', time: '25:00' }))
      .toEqual({ id: 'x', date: '2026-12-22', category: 'n', order: 2, messages: [], notes: 'call first', time: '', workshopid: '' });
    // the first version of this screen stored plain strings
    expect(parseEntry('x', { date: '2026-12-22', category: 'n', messages: ['a', ' '] })!.messages).toEqual([msg('a')]);
    expect(parseEntry('x', { date: '2026-02-30', category: 'n', messages: ['a'] })).toBeNull();
    expect(parseEntry('x', { date: '2026-12-22', messages: ['a'] })).toBeNull();
    expect(parseEntry('x', { date: '2026-12-22', category: 'n', messages: ['  '] })).toBeNull();
    expect(parseEntry('x', null)).toBeNull();
  });

  it('a day lists its categories in list order, removed ones last; other months show nothing', () => {
    const days = buildMonth({ year: 2026, month: 12 }, '2026-12-21',
      [entry('2026-12-22', 'gone', 'old'), entry('2026-12-22', 'e', 'Subject: hi\nbody'), entry('2026-12-22', 'n', 'one', 'two'), entry('2026-11-30', 'n', 'x')], CATS);
    expect(days.length).toBe(35);
    expect(days[0]).toEqual(jasmine.objectContaining({ key: '2026-11-30', inMonth: false, items: [] }));
    expect(days.find(d => d.key === '2026-12-22')!.items.map(i => [i.name, i.tone, i.count, i.preview]))
      .toEqual([['Notification', 1, 2, 'one'], ['Email', 3, 1, 'Subject: hi'], ['Removed category', 0, 1, 'old']]);
    expect(days.find(d => d.isToday)!.key).toBe('2026-12-21');
    expect(days.find(d => d.key === '2026-12-20')!.isPast).toBeTrue();
  });

  it('saves only what changed; text cleared or a category removed deletes its doc', () => {
    const loaded = [entry('2026-12-22', 'n', 'a'), entry('2026-12-22', 'w', 'b'), entry('2026-12-22', 'e', 'c')];
    const s = sectionsFrom(loaded, CATS);
    expect(planIsEmpty(planDay('2026-12-22', loaded, s))).toBeTrue();
    s[0].messages.push(msg('  '), msg(' new '));
    s[2].messages[0].text = ' ';
    const plan = planDay('2026-12-22', loaded, s.filter(x => x.category !== 'w'));
    expect(plan.set).toEqual([entry('2026-12-22', 'n', 'a', 'new')]);
    expect(plan.remove).toEqual([entryId('2026-12-22', 'w'), entryId('2026-12-22', 'e')]);
    expect(applyPlan(loaded, plan)).toEqual([entry('2026-12-22', 'n', 'a', 'new')]);
    expect(loaded[0].messages).toEqual([msg('a')]);      // the dialog works on a copy
  });

  it('a new blank block is nothing to save', () => {
    expect(planIsEmpty(planDay('2026-12-23', [], [newSection('x', 'n', [])]))).toBeTrue();
  });

  it('a category can repeat: its blocks keep the order they were added, each with its own doc', () => {
    const loaded = [{ ...entry('2026-12-22', 'w', 'first'), id: 'zz' }, entry('2026-12-22', 'n', 'push')];
    let s = sectionsFrom(loaded, CATS);
    for (const [id, category] of [['bb', 'w'], ['e1', 'e'], ['aa', 'w']]) s = [...s, newSection(id, category, s)];
    expect(s.map(x => [x.id, x.order])).toEqual([[entryId('2026-12-22', 'n'), 0], ['zz', 0], ['bb', 1], ['e1', 0], ['aa', 2]]);
    s.slice(2).forEach(x => { x.messages[0].text = x.id; });
    const plan = planDay('2026-12-22', loaded, s);
    expect(plan.set.map(e => e.id)).toEqual(['bb', 'e1', 'aa']);        // the stored ones are not written again
    const now = applyPlan(loaded, plan);
    expect(sectionsFrom(now, CATS).map(x => x.id)).toEqual([entryId('2026-12-22', 'n'), 'zz', 'bb', 'aa', 'e1']);
    expect(buildMonth({ year: 2026, month: 12 }, '2026-12-21', now, CATS).find(d => d.key === '2026-12-22')!.items.map(i => `${i.name}: ${i.preview}`))
      .toEqual(['Notification: push', 'Wati: first', 'Wati: bb', 'Wati: aa', 'Email: e1']);
    // one of them removed: only its doc goes
    expect(planDay('2026-12-22', now, sectionsFrom(now, CATS).filter(x => x.id !== 'bb'))).toEqual({ set: [], remove: ['bb'] });
  });

  it('notes belong to their block: a change on their own, kept without a message, cleared again', () => {
    const loaded = [entry('2026-12-22', 'n', 'a'), entry('2026-12-22', 'w', 'b')];
    const s = sectionsFrom(loaded, CATS);
    s[1].notes = ' ask Priya ';
    const plan = planDay('2026-12-22', loaded, s);
    expect(plan).toEqual({ set: [{ ...entry('2026-12-22', 'w', 'b'), notes: 'ask Priya' }], remove: [] });
    s[1].messages[0].text = '';
    const only = planDay('2026-12-22', loaded, s).set;
    expect(only).toEqual([{ ...entry('2026-12-22', 'w'), notes: 'ask Priya' }]);
    expect(buildMonth({ year: 2026, month: 12 }, '2026-12-21', only, CATS).find(d => d.key === '2026-12-22')!.items[0])
      .toEqual(jasmine.objectContaining({ preview: 'ask Priya', count: 0 }));
    s[1].notes = ' ';
    expect(planDay('2026-12-22', loaded, s)).toEqual({ set: [], remove: [entryId('2026-12-22', 'w')] });
  });

  it('a message keeps its own name; blank or the default itself is no name', () => {
    const loaded = [entry('2026-12-22', 'n', 'a', 'b')];
    const [s] = sectionsFrom(loaded, CATS);
    expect([defaultTitle(s, 0), defaultTitle(s, 1), defaultTitle({ ...s, messages: [newMessage()] }, 0)]).toEqual(['Message 1', 'Message 2', 'Message']);
    s.messages[1].title = ' Evening reminder ';
    expect([settleTitle(s, 0), settleTitle(s, 1)]).toEqual([null, 'Evening reminder']);
    const plan = planDay('2026-12-22', loaded, [s]);
    expect(plan.set[0].messages).toEqual([msg('a'), msg('b', 'Evening reminder')]);          // the name alone is a change
    const again = sectionsFrom(plan.set, CATS);
    expect(planIsEmpty(planDay('2026-12-22', plan.set, again))).toBeTrue();
    again[0].messages[1].title = 'Message 2';
    expect(settleTitle(again[0], 1)).toBeNull();
    again[0].messages[1].title = '  ';
    expect(settleTitle(again[0], 1)).toBeNull();
    expect(planDay('2026-12-22', plan.set, again).set[0].messages).toEqual([msg('a'), msg('b')]);   // back to no name
  });

  it('a name without text is kept, and the month shows it', () => {
    const s = [{ ...newSection('x', 'n', []), messages: [{ title: 'Launch note', text: ' ' }] }];
    const plan = planDay('2026-12-23', [], s);
    expect(plan.set[0].messages).toEqual([msg('', 'Launch note')]);
    const day = buildMonth({ year: 2026, month: 12 }, '2026-12-21', plan.set, CATS).find(d => d.key === '2026-12-23')!;
    expect(day.items[0].preview).toBe('Launch note');
  });

  it('a day goes by time; without one a block comes last, in the order of the category list', () => {
    const at = (id: string, category: string, time: string): DayEntry => ({ ...entry('2026-12-22', category, id), id, time });
    const all = [at('a', 'n', ''), at('b', 'w', '18:05'), at('c', 'e', '09:30'), at('d', 'w', '09:30'), at('e', 'w', '00:15')];
    expect(sectionsFrom(all, CATS).map(s => s.id)).toEqual(['e', 'd', 'c', 'b', 'a']);
    expect(buildMonth({ year: 2026, month: 12 }, '2026-12-21', all, CATS).find(d => d.key === '2026-12-22')!.items.map(i => i.time))
      .toEqual(['12:15 AM', '9:30 AM', '9:30 AM', '6:05 PM', '']);
    expect(clockOf('12:00')).toBe('12:00 PM');
  });

  it('a new time is a change; a time alone is kept', () => {
    const loaded = [entry('2026-12-22', 'w', 'b')];
    const s = sectionsFrom(loaded, CATS);
    s[0].time = '07:45';
    expect(planDay('2026-12-22', loaded, s).set).toEqual([{ ...loaded[0], time: '07:45' }]);
    expect(planDay('2026-12-22', [], [{ ...newSection('x', 'n', []), time: '07:45' }]).set.length).toBe(1);
  });

  it('the view is what a save would store: by time, blank ones left out, headings only where they help', () => {
    const add = (id: string, category: string, time: string, notes: string, ...messages: Array<{ title: string | null; text: string }>) =>
      ({ ...newSection(id, category, []), time, notes, messages });
    const s = [
      add('a', 'e', '18:30', '', { title: null, text: ' Late\nmail ' }),
      add('b', 'w', '09:15', ' ask Priya ', { title: null, text: 'one' }, { title: 'Second', text: '' }, newMessage()),
      add('c', 'n', '', '', newMessage()),
      add('d', 'gone', '', 'only notes', newMessage()),
    ];
    expect(viewOf('2026-12-22', s, CATS)).toEqual([
      { id: 'b', category: 'w', workshopid: '', name: 'Wati', tone: 2, time: '9:15 AM', notes: 'ask Priya', messages: [{ ...msg('one', 'Message 1'), named: false }, { ...msg('', 'Second'), named: true }] },
      { id: 'a', category: 'e', workshopid: '', name: 'Email', tone: 3, time: '6:30 PM', notes: '', messages: [{ ...msg('Late\nmail'), named: false }] },
      { id: 'd', category: 'gone', workshopid: '', name: 'Removed category', tone: 0, time: '', notes: 'only notes', messages: [] },
    ]);
    expect(viewOf('2026-12-22', [], CATS)).toEqual([]);
  });

  it('a block keeps its workshop: a change on its own is saved, a workshop alone is nothing written', () => {
    expect(parseEntry('x', { date: '2026-12-22', category: 'n', messages: ['a'], workshopid: ' w1 ' })!.workshopid).toBe('w1');
    expect(parseEntry('x', { date: '2026-12-22', category: 'n', messages: ['a'], workshopid: 7 })!.workshopid).toBe('');
    const loaded = [entry('2026-12-22', 'n', 'a')];
    const s = sectionsFrom(loaded, CATS);
    s[0].workshopid = 'w1';
    expect(planDay('2026-12-22', loaded, s).set).toEqual([{ ...loaded[0], workshopid: 'w1' }]);
    expect(viewOf('2026-12-22', s, CATS)[0].workshopid).toBe('w1');
    const fresh = newSection('x', 'n', s, 'w1');
    expect(fresh.workshopid).toBe('w1');
    expect(planIsEmpty(planDay('2026-12-23', [], [fresh]))).toBeTrue();
  });

  it('a filter: all, one workshop, or none at all', () => {
    const ids = ['', 'w1', 'w2'];
    expect(ids.filter(id => passes('', id))).toEqual(ids);
    expect(ids.filter(id => passes('w1', id))).toEqual(['w1']);
    expect(ids.filter(id => passes(NO_WORKSHOP, id))).toEqual(['']);
  });

  it('workshops go by title, numbers as numbers; the same title newest first with its date', () => {
    const at = (day: number) => new Date(2026, 0, day, 10).getTime();
    const list = workshopOptions([
      { id: 'b', title: 'Money 10', start: null, evergreen: false }, { id: 'c', title: ' money 2 ', start: at(5), evergreen: false },
      { id: 'd', title: 'Money 2', start: at(9), evergreen: false }, { id: 'e', title: undefined, start: null, evergreen: true },
    ]);
    expect(list.map(o => [o.id, o.name])).toEqual([['d', 'Money 2'], ['c', 'money 2'], ['b', 'Money 10'], ['e', 'Untitled workshop']]);
    expect(list[0].hint).toContain('9');
    expect(list[2].hint).toBe('');
    expect(list[3].hint).toBe('Evergreen');
    expect(findOptions(list, ' 2  MON ').map(o => o.id)).toEqual(['d', 'c']);
    expect(findOptions(list, 'evergreen').map(o => o.id)).toEqual(['e']);
    expect(findOptions(list, '  ').length).toBe(4);
  });

  it('category names: not blank, not twice, at least one', () => {
    expect(checkCategories([])).toBe('none');
    expect(checkCategories([{ id: 'a', name: ' ' }])).toBe('blank');
    expect(checkCategories([{ id: 'a', name: 'Email' }, { id: 'b', name: ' email' }])).toBe('duplicate');
    expect(checkCategories(CATS)).toBe('');
    expect(categoriesChanged(CATS, CATS.map(c => ({ ...c, name: `${c.name} ` })))).toBeFalse();
  });

  it('a rename keeps the id, and what another admin did meanwhile stays', () => {
    const stored = [{ id: 'n', name: 'Notification', note: 'keep' }, { id: 'w', name: 'WhatsApp' }, { id: 'e', name: 'Email' }, { id: 'z', name: 'Theirs' }];
    const draft: Category[] = [{ id: 'n', name: 'Push' }, { id: 'w', name: 'Wati' }, { id: 'q', name: ' Channel ' }];     // e removed
    expect(mergeCategories(stored, CATS, draft)).toEqual([
      { id: 'n', name: 'Push', note: 'keep' }, { id: 'w', name: 'WhatsApp' }, { id: 'z', name: 'Theirs' }, { id: 'q', name: 'Channel' },
    ]);
  });

  it('colours go by place in the list and start again after the sixth', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ id: `${i}`, name: `${i}` }));
    expect([toneOf(many, '0'), toneOf(many, '5'), toneOf(many, '6'), toneOf(many, 'x')]).toEqual([1, 6, 1, 0]);
    expect(nameOf(CATS, 'x')).toBe('Removed category');
  });
});
