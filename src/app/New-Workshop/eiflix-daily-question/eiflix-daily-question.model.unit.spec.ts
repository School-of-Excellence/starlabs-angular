import {
  APP_TEXT_DEFAULTS, AnswersState, DailyQuestion, DEFAULT_MAX_LENGTH, Person, QuestionDraft, RESERVED_QUESTION_ID,
  SETTINGS_MERGE_FIELDS, SettingsForm, TEXT_DEFAULTS, TEXT_KEYS, TextKey, WIDGET_TEXT_DEFAULTS, addDays, addMonths,
  answerCountFrom, answersStateFrom, assertWritableId, buildCalendar, buildTexts, changedMergeFields, checkDraft,
  checkSettings, chipFor, classifyDay, cloneForm, dartInt, dayKey, deleteConfirmText, deleteDecision, draftFrom,
  formatDayLong, formatDayShort, groupByDate, hasAnswers, isAnsweredState, isDayClosed, isRealDay, lastEnabledDay, maxLengthValue,
  monthGrid, monthOf, monthRange, monthTitle, newDraft, nextFreeDay, offsetLabel, parseQuestion, parseQuestions,
  parseSettings, planQuestionSave, questionPayload, searchPeople, settingsFingerprint, settingsPayload,
  settingsSaveAllowed, settingsWrite, settingsWriteData, withType, zoneOptions,
} from './eiflix-daily-question.model';

const q = (id: string, date: string, extra: Partial<DailyQuestion> = {}): DailyQuestion => ({
  id, date, enabled: true, question: `Q ${id}`, description: '', type: 'text', options: [], maxlength: 500, required: true, ...extra,
});

const draft = (extra: Partial<QuestionDraft> = {}): QuestionDraft => ({ ...newDraft('2026-12-10'), question: 'How are you?', ...extra });

/** Stands for deleteField() in the tests. */
const DELETE = Symbol('deleteField');

/**
 * Firestore `set(data, { mergeFields })`, as the SDK does it: a listed path missing from data THROWS ("specified in your
 * field mask but missing from your input data"); each listed path is REPLACED by data's value there (DELETE removes
 * it); anything in data outside the list is dropped; nothing else on the doc changes.
 */
function applyMergeFields(existing: Record<string, any>, data: Record<string, any>, fields: readonly string[]): Record<string, any> {
  const out = JSON.parse(JSON.stringify(existing));
  for (const path of fields) {
    const parts = path.split('.');
    let src: any = data;
    for (const p of parts) src = src?.[p];
    if (src === undefined) throw new Error(`mask path ${path} missing from data`);
    const leaf = parts[parts.length - 1];
    let dst = out;
    if (src === DELETE) {
      for (const p of parts.slice(0, -1)) dst = dst?.[p];
      if (dst && typeof dst === 'object') delete dst[leaf];
      continue;
    }
    for (const p of parts.slice(0, -1)) {
      if (typeof dst[p] !== 'object' || dst[p] === null || Array.isArray(dst[p])) dst[p] = {};
      dst = dst[p];
    }
    dst[leaf] = JSON.parse(JSON.stringify(src));
  }
  return out;
}

/** What the header Save leaves on `live`: the form loaded (`loaded`) saved as `next`. */
function saveOver(live: Record<string, any>, loaded: SettingsForm, next: SettingsForm): Record<string, any> {
  const w = settingsWrite(loaded, next);
  return applyMergeFields(live, settingsWriteData(w, DELETE, 'SERVER_TS'), w.fields);
}

/** The leaf paths of a write (arrays and sentinels are leaves). */
const leaves = (o: Record<string, any>, pre = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? leaves(v, `${pre}${k}.`) : [`${pre}${k}`]));

describe('EiFlix daily question — day keys (the settings zone, never the browser zone)', () => {
  it('India: 23:59 IST is still the 7th, 00:00 IST is the 8th, while UTC says the 7th for both', () => {
    expect(dayKey(Date.UTC(2026, 11, 7, 18, 29, 59), 330)).toBe('2026-12-07');
    expect(dayKey(Date.UTC(2026, 11, 7, 18, 30, 0), 330)).toBe('2026-12-08');
    expect(dayKey(Date.UTC(2026, 11, 7, 18, 30, 0), 0)).toBe('2026-12-07');
  });

  it('UTC midnight is already 05:30 in India (same day), and a negative zone is still the day before', () => {
    expect(dayKey(Date.UTC(2026, 11, 8, 0, 0), 330)).toBe('2026-12-08');
    expect(dayKey(Date.UTC(2026, 11, 8, 3, 0), -300)).toBe('2026-12-07');
    expect(dayKey(Date.UTC(2026, 11, 31, 20, 0), 330)).toBe('2027-01-01');
  });

  it('checks real days and adds days across months and years', () => {
    expect(isRealDay('2026-12-08')).toBeTrue();
    expect(isRealDay('2026-02-30')).toBeFalse();
    expect(isRealDay('2026-2-3')).toBeFalse();
    expect(isRealDay('')).toBeFalse();
    expect(isRealDay(undefined)).toBeFalse();
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('formats the clash line and the date field as drawn', () => {
    expect(formatDayShort('2026-12-09')).toBe('9 Dec 2026');
    expect(formatDayLong('2026-12-08')).toBe('Tue, 8 Dec 2026');
    expect(formatDayLong('nope')).toBe('');
  });
});

describe('EiFlix daily question — month grid', () => {
  it('December 2026: Monday first, Mon 30 Nov … Sun 3 Jan', () => {
    const g = monthGrid({ year: 2026, month: 12 });
    expect(g.length).toBe(35);
    expect(g[0]).toEqual({ key: '2026-11-30', day: 30, inMonth: false });
    expect(g[1]).toEqual({ key: '2026-12-01', day: 1, inMonth: true });
    expect(g[34]).toEqual({ key: '2027-01-03', day: 3, inMonth: false });
    expect(g.filter(d => d.inMonth).length).toBe(31);
  });

  it('February 2027 starts on a Monday and ends on a Sunday: exactly four weeks', () => {
    const g = monthGrid({ year: 2027, month: 2 });
    expect(g.length).toBe(28);
    expect(g.every(d => d.inMonth)).toBeTrue();
  });

  it('August 2026 starts on a Saturday: six whole weeks, still Monday first', () => {
    const g = monthGrid({ year: 2026, month: 8 });
    expect(g.length).toBe(42);
    expect(g[0].key).toBe('2026-07-27');
    expect(g[5]).toEqual({ key: '2026-08-01', day: 1, inMonth: true });
    expect(g[41].key).toBe('2026-09-06');
  });

  it('moves months across years and knows leap Februaries', () => {
    expect(addMonths({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(addMonths({ year: 2026, month: 1 }, -1)).toEqual({ year: 2025, month: 12 });
    expect(monthRange({ year: 2028, month: 2 })).toEqual({ first: '2028-02-01', last: '2028-02-29' });
    expect(monthTitle({ year: 2026, month: 12 })).toBe('December 2026');
    expect(monthOf('2026-12-08')).toEqual({ year: 2026, month: 12 });
  });
});

describe('EiFlix daily question — reading questions like the apps', () => {
  it('copies DailyQuestion.fromMap: trims, defaults on, clamps max length', () => {
    const x = parseQuestion('a', { date: '2026-12-08', question: ' Hi? ', type: 'RADIO ', options: ['  ', 'Yes', 5], maxlength: 99999 });
    expect(x).toEqual({
      id: 'a', date: '2026-12-08', enabled: true, question: 'Hi?', description: '', type: 'radio', options: ['Yes', '5'],
      maxlength: 5000, required: true,
    });
    expect(parseQuestion('b', { date: '2026-12-08', question: 'x', maxlength: 0 })!.maxlength).toBe(1);
    expect(parseQuestion('c', { date: '2026-12-08', question: 'x', maxlength: '800' })!.maxlength).toBe(800);
    expect(parseQuestion('d', { date: '2026-12-08', question: 'x' })!.maxlength).toBe(DEFAULT_MAX_LENGTH);
    expect(parseQuestion('e', { date: '2026-12-08', question: 'x', type: 'dropdown' })!.type).toBe('text');
  });

  it("options read like Dart '$e': a null option is the text \"null\", numbers become text, blanks drop", () => {
    expect(parseQuestion('a', { date: '2026-12-08', question: 'x', type: 'radio', options: [null, 3, ' B '] })!.options)
      .toEqual(['null', '3', 'B']);
    expect(parseQuestion('a', { date: '2026-12-08', question: 'x', type: 'radio', options: 'Yes' })).toBeNull();
  });

  it('a map without a prototype still reads as a map; a class instance does not', () => {
    const m = Object.assign(Object.create(null), { date: '2026-12-08', question: 'x' });
    expect(parseQuestion('a', m)!.question).toBe('x');
    class Stamp { date = '2026-12-08'; question = 'x'; }
    expect(parseQuestion('a', new Stamp())).toBeNull();
    expect(parseSettings({ restore: new Stamp() }).form.restoreEnabled).toBeFalse();
  });

  it('a stored date that is not exact (a stray space) reads as OFF: the apps\' equality query never finds it', () => {
    const x = parseQuestion('a', { date: '2026-12-10 ', question: 'x' })!;
    expect(x.date).toBe('2026-12-10');          // listed on its day, so its first save writes the trimmed date
    expect(x.enabled).toBeFalse();
    expect(parseQuestion('b', { date: ' 2026-12-10', question: 'x', enabled: true })!.enabled).toBeFalse();
    expect(parseQuestion('c', { date: '2026-12-10', question: 'x' })!.enabled).toBeTrue();
    // so the day counts as a gap, and the next free day is that day
    expect(lastEnabledDay([x])).toBe('');
    expect(nextFreeDay('2026-12-10', [x])).toBe('2026-12-10');
  });

  it('only an explicit false turns enabled / required off', () => {
    expect(parseQuestion('a', { date: '2026-12-08', question: 'x', enabled: false })!.enabled).toBeFalse();
    expect(parseQuestion('a', { date: '2026-12-08', question: 'x', enabled: 'false' })!.enabled).toBeTrue();
    expect(parseQuestion('a', { date: '2026-12-08', question: 'x', required: false })!.required).toBeFalse();
    expect(parseQuestion('a', { date: '2026-12-08', question: 'x', required: null })!.required).toBeTrue();
  });

  it('skips invalid docs: no date, a bad date, no question, a choice with no options, no data', () => {
    expect(parseQuestion('a', { question: 'x' })).toBeNull();
    expect(parseQuestion('a', { date: '2026-12-8', question: 'x' })).toBeNull();
    expect(parseQuestion('a', { date: '2026-12-08', question: '   ' })).toBeNull();
    expect(parseQuestion('a', { date: '2026-12-08', question: 'x', type: 'checkbox', options: [' ', ''] })).toBeNull();
    expect(parseQuestion('a', { date: '2026-12-08', question: 'x', type: 'radio' })).toBeNull();
    expect(parseQuestion('a', null)).toBeNull();
    expect(parseQuestion('a', ['2026-12-08'])).toBeNull();
  });

  it('never lists _streaks, even when it looks like a question', () => {
    expect(parseQuestion(RESERVED_QUESTION_ID, { date: '2026-12-08', question: 'x' })).toBeNull();
    const list = parseQuestions([
      { id: '_streaks', data: { date: '2026-12-08', question: 'x' } },
      { id: 'stub', data: { docid: 'stub' } },
      { id: 'ok', data: { date: '2026-12-08', question: 'Fine' } },
    ]);
    expect(list.map(x => x.id)).toEqual(['ok']);
  });

  it('groups every question of a date, enabled first, each id once', () => {
    const m = groupByDate([
      q('b', '2026-12-09', { enabled: false, question: 'A off' }),
      q('a', '2026-12-09', { question: 'Z on' }),
      q('a', '2026-12-09', { question: 'Z on' }),
      q('c', '2026-12-10'),
    ]);
    expect(m.get('2026-12-09')!.map(x => x.id)).toEqual(['a', 'b']);
    expect(m.get('2026-12-10')!.length).toBe(1);
  });

  it('two enabled on one date: listed in document-id order (the apps\' order), not by the question text or locale', () => {
    const m = groupByDate([
      q('k2', '2026-12-09', { question: 'Apple' }),
      q('k1', '2026-12-09', { question: 'Zebra' }),
      q('b', '2026-12-10'), q('Z', '2026-12-10'), q('a', '2026-12-10'),
    ]);
    expect(m.get('2026-12-09')!.map(x => x.id)).toEqual(['k1', 'k2']);
    expect(m.get('2026-12-10')!.map(x => x.id)).toEqual(['Z', 'a', 'b']);   // code-unit order: upper case first
  });

  it('the last enabled day and the next free day ignore switched-off questions', () => {
    const qs = [q('a', '2026-12-08'), q('b', '2026-12-09'), q('c', '2026-12-10', { enabled: false }), q('d', '2026-12-20', { enabled: false })];
    expect(lastEnabledDay(qs)).toBe('2026-12-09');
    expect(lastEnabledDay([])).toBe('');
    expect(nextFreeDay('2026-12-08', qs)).toBe('2026-12-10');
    expect(nextFreeDay('2026-12-11', qs)).toBe('2026-12-11');
  });
});

describe('EiFlix daily question — calendar cells', () => {
  const today = '2026-12-08';
  // As mockup B: 1..10 and 12, 13 have questions; 10 is off; 11 is the gap; 14.. are empty.
  const qs: DailyQuestion[] = [
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => q(`d${d}`, `2026-12-0${d}`)),
    q('d10', '2026-12-10', { enabled: false }),
    q('d12', '2026-12-12'), q('d13', '2026-12-13'),
    q('nov30', '2026-11-30'),
  ];
  const cells = buildCalendar({ year: 2026, month: 12 }, today, qs, lastEnabledDay(qs));
  const cell = (key: string) => cells.find(c => c.key === key)!;

  it('marks today, the off day, the gap, and the empty days', () => {
    expect(cell('2026-12-08').isToday).toBeTrue();
    expect(cell('2026-12-08').kind).toBe('question');
    expect(cell('2026-12-10').kind).toBe('question');
    expect(cell('2026-12-10').allOff).toBeTrue();
    expect(cell('2026-12-11').kind).toBe('gap');
    expect(cell('2026-12-14').kind).toBe('empty');
    expect(cell('2026-12-31').kind).toBe('empty');
  });

  it('another month\'s days are plain, even when they have a question', () => {
    expect(cell('2026-11-30').kind).toBe('out');
    expect(cell('2026-11-30').questions).toEqual([]);
    expect(cell('2027-01-03').kind).toBe('out');
  });

  it('a past empty day is plain (no +), never a gap', () => {
    const c = buildCalendar({ year: 2026, month: 12 }, today, [q('x', '2026-12-20')], '2026-12-20');
    expect(c.find(x => x.key === '2026-12-03')!.kind).toBe('past');
    expect(c.find(x => x.key === '2026-12-03')!.isPast).toBeTrue();
    expect(c.find(x => x.key === '2026-12-08')!.kind).toBe('gap');     // today, empty, before the last question
    expect(c.find(x => x.key === '2026-12-19')!.kind).toBe('gap');
    expect(c.find(x => x.key === '2026-12-21')!.kind).toBe('empty');
  });

  it('a day lists ALL its questions: two enabled on one date both show; mixed days tag the off one', () => {
    const c = buildCalendar({ year: 2026, month: 12 }, today, [
      q('x', '2026-12-15'), q('y', '2026-12-15'),
      q('on', '2026-12-16'), q('off', '2026-12-16', { enabled: false }),
    ], '2026-12-16');
    expect(c.find(x => x.key === '2026-12-15')!.questions.map(x => x.id)).toEqual(['x', 'y']);
    const mixed = c.find(x => x.key === '2026-12-16')!;
    expect(mixed.questions.map(x => x.id)).toEqual(['on', 'off']);
    expect(mixed.mixed).toBeTrue();
    expect(mixed.allOff).toBeFalse();
  });

  it('the gap counts only enabled questions: after the last ENABLED one, empty days are plain empties', () => {
    expect(classifyDay('2026-12-14', true, today, [], '2026-12-13')).toBe('empty');
    expect(classifyDay('2026-12-12', true, today, [], '2026-12-13')).toBe('gap');
    expect(classifyDay('2026-12-12', true, today, [], '')).toBe('empty');
  });
});

describe('EiFlix daily question — the dialog rules (Save question)', () => {
  const today = '2026-12-08';
  const ctx = (extra: Partial<Parameters<typeof checkDraft>[1]> = {}) => ({ original: null, today, answered: false, sameDate: [], ...extra });

  it('a filled new text question on a future day can be saved', () => {
    expect(checkDraft(draft(), ctx()).canSave).toBeTrue();
  });

  it('an empty question can not', () => {
    const c = checkDraft(draft({ question: '  ' }), ctx());
    expect(c.questionOk).toBeFalse();
    expect(c.canSave).toBeFalse();
  });

  it('a choice question needs at least one non-empty option', () => {
    expect(checkDraft(draft({ type: 'radio', options: ['', '  '] }), ctx()).canSave).toBeFalse();
    expect(checkDraft(draft({ type: 'checkbox', options: [] }), ctx()).optionsOk).toBeFalse();
    expect(checkDraft(draft({ type: 'radio', options: ['', 'Yes'] }), ctx()).canSave).toBeTrue();
  });

  it('max length: empty is the default 500; outside 1..5000 or not whole blocks; choice types ignore it', () => {
    expect(maxLengthValue(null)).toBe(500);
    expect(maxLengthValue('')).toBe(500);
    expect(maxLengthValue('42')).toBe(42);
    expect(maxLengthValue(5000)).toBe(5000);
    expect(maxLengthValue(0)).toBeNull();
    expect(maxLengthValue(5001)).toBeNull();
    expect(maxLengthValue(12.5)).toBeNull();
    expect(checkDraft(draft({ maxlength: 0 }), ctx()).canSave).toBeFalse();
    expect(checkDraft(draft({ maxlength: 6000 }), ctx()).maxLengthOk).toBeFalse();
    expect(checkDraft(draft({ type: 'radio', options: ['A'], maxlength: 0 }), ctx()).canSave).toBeTrue();
  });

  it('no date, or not a real one, blocks', () => {
    expect(checkDraft(draft({ date: '' }), ctx()).canSave).toBeFalse();
    expect(checkDraft(draft({ date: '2026-02-30' }), ctx()).dateOk).toBeFalse();
  });

  it('two ENABLED on one date: the clash blocks and names the other question', () => {
    const other = q('other', '2026-12-10');
    const c = checkDraft(draft(), ctx({ sameDate: [other] }));
    expect(c.clash).toBe(other);
    expect(c.canSave).toBeFalse();
  });

  it('switching ON an off question clashes with another enabled one that date', () => {
    const mine = q('mine', '2026-12-12', { enabled: false });
    const other = q('other', '2026-12-12');
    const c = checkDraft({ ...draftFrom(mine), enabled: true }, ctx({ original: mine, sameDate: [mine, other] }));
    expect(c.clash).toBe(other);
    expect(c.canSave).toBeFalse();
    expect(checkDraft(draftFrom(mine), ctx({ original: mine, sameDate: [mine, other] })).canSave).toBeTrue();   // still off
  });

  it('a switched-off duplicate is allowed, either way round', () => {
    expect(checkDraft(draft({ enabled: false }), ctx({ sameDate: [q('other', '2026-12-10')] })).canSave).toBeTrue();
    expect(checkDraft(draft(), ctx({ sameDate: [q('other', '2026-12-10', { enabled: false })] })).canSave).toBeTrue();
  });

  it('the question itself, another date, or _streaks never clash', () => {
    const self = q('me', '2026-12-10');
    expect(checkDraft(draftFrom(self), ctx({ original: self, sameDate: [self] })).clash).toBeNull();
    expect(checkDraft(draft(), ctx({ sameDate: [q('x', '2026-12-11')] })).clash).toBeNull();
    expect(checkDraft(draft(), ctx({ sameDate: [q(RESERVED_QUESTION_ID, '2026-12-10')] })).clash).toBeNull();
  });

  it('a NEW question on a past day is blocked, even switched off; today is fine', () => {
    expect(checkDraft(draft({ date: '2026-12-07' }), ctx()).pastBlocked).toBeTrue();
    expect(checkDraft(draft({ date: '2026-12-07', enabled: false }), ctx()).canSave).toBeFalse();
    expect(checkDraft(draft({ date: today }), ctx()).canSave).toBeTrue();
  });

  it('a question whose day is over can not be saved at all (2026-12-10): no typo fix, no switch on or off, no move', () => {
    const pastOn = q('p1', '2026-12-05');
    const pastOff = q('p2', '2026-12-05', { enabled: false });
    for (const [d, original] of [
      [{ ...draftFrom(pastOn), question: 'Fixed typo' }, pastOn],
      [{ ...draftFrom(pastOn), enabled: false }, pastOn],
      [{ ...draftFrom(pastOff), enabled: true }, pastOff],
      [{ ...draftFrom(pastOff), date: '2026-12-20' }, pastOff],
      [draftFrom(pastOn), pastOn],
    ] as Array<[QuestionDraft, DailyQuestion]>) {
      const c = checkDraft(d, ctx({ original }));
      expect(c.dayClosed).toBeTrue();
      expect(c.canSave).toBeFalse();
    }
  });

  it('today\'s question and later ones stay editable; a new question is never "closed"', () => {
    const t = q('t', today);
    expect(checkDraft({ ...draftFrom(t), question: 'Fixed typo' }, ctx({ original: t })).dayClosed).toBeFalse();
    expect(checkDraft({ ...draftFrom(t), question: 'Fixed typo' }, ctx({ original: t })).canSave).toBeTrue();
    expect(isDayClosed(q('f', '2026-12-20'), today)).toBeFalse();
    expect(isDayClosed(null, today)).toBeFalse();
    expect(isDayClosed(q('x', '2026-02-30'), today)).toBeFalse();
    expect(isDayClosed(q('y', '2026-12-07'), today)).toBeTrue();
  });

  it('moving a date into the past is blocked', () => {
    const future = q('f', '2026-12-20');
    expect(checkDraft({ ...draftFrom(future), date: '2026-12-01' }, ctx({ original: future })).pastBlocked).toBeTrue();
  });

  it('the past rule uses the settings-zone day: at 00:15 IST the 7th is already past although UTC still says the 7th', () => {
    const istToday = dayKey(Date.UTC(2026, 11, 7, 18, 45), 330);
    expect(istToday).toBe('2026-12-08');
    expect(checkDraft(draft({ date: '2026-12-07' }), ctx({ today: istToday })).pastBlocked).toBeTrue();
    expect(checkDraft(draft({ date: '2026-12-07' }), ctx({ today: dayKey(Date.UTC(2026, 11, 7, 18, 45), 0) })).pastBlocked).toBeFalse();
  });

  it('the date is locked once answered (or while the count is unknown): a moved date blocks', () => {
    const answered = q('a', '2026-12-20');
    expect(checkDraft({ ...draftFrom(answered), date: '2026-12-21' }, ctx({ original: answered, answered: true })).dateLockBroken).toBeTrue();
    expect(checkDraft({ ...draftFrom(answered), question: 'New words' }, ctx({ original: answered, answered: true })).canSave).toBeTrue();
    expect(checkDraft({ ...draftFrom(answered), date: '2026-12-21' }, ctx({ original: answered, answered: false })).canSave).toBeTrue();
  });

  it('switching the type keeps a row to type in; editing a choice question starts with no max length', () => {
    const t = withType(draft(), 'radio');
    expect(t.options).toEqual(['']);
    expect(withType({ ...t, options: ['A'] }, 'text').options).toEqual(['A']);
    expect(draftFrom(q('r', '2026-12-10', { type: 'radio', options: ['A'] })).maxlength).toBeNull();
    expect(draftFrom(q('t', '2026-12-10', { maxlength: 800 })).maxlength).toBe(800);
  });
});

describe('EiFlix daily question — what a question save writes', () => {
  it('text: no options, max length (default 500), trimmed, nothing else', () => {
    const p = questionPayload(draft({ question: '  Hi  ', description: ' d ', options: ['stale'], maxlength: '' }));
    expect(p).toEqual({ date: '2026-12-10', question: 'Hi', type: 'text', description: 'd', enabled: true, required: true, maxlength: 500 });
    expect('options' in p).toBeFalse();
  });

  it('a max length typed as text is written as a NUMBER', () => {
    expect(questionPayload(draft({ maxlength: '42' }))['maxlength']).toBe(42);
    expect(questionPayload(draft({ maxlength: ' 800 ' }))['maxlength']).toBe(800);
  });

  it('choice: trimmed non-empty options, no max length', () => {
    const p = questionPayload(draft({ type: 'checkbox', options: [' A ', '', 'B'], maxlength: 900, required: false, enabled: false }));
    expect(p).toEqual({ date: '2026-12-10', question: 'How are you?', type: 'checkbox', description: '', enabled: false, required: false, options: ['A', 'B'] });
    expect('maxlength' in p).toBeFalse();
  });
});

describe('EiFlix daily question — answers state and the save plan (fail closed)', () => {
  const today = '2026-12-08';

  it('only a count of exactly 0 is "no answers": counting, unknown and some all lock the date', () => {
    expect((['counting', 'unknown', 'some'] as AnswersState[]).map(isAnsweredState)).toEqual([true, true, true]);
    expect(isAnsweredState('none')).toBeFalse();
    expect(answersStateFrom({ ok: false })).toBe('unknown');
    expect(answersStateFrom({ ok: true, count: 0 })).toBe('none');
    expect(answersStateFrom({ ok: true, count: 2 })).toBe('some');
    expect(isAnsweredState(answersStateFrom(answerCountFrom(undefined)))).toBeTrue();
  });

  it('a moved date: the fresh recount decides — answers, a failed count or no recount at all lock it', () => {
    const o = q('o', '2026-12-20');
    const moved = { ...draftFrom(o), date: '2026-12-21' };
    expect(planQuestionSave(moved, o, today, [], { ok: false })).toBe('locked');
    expect(planQuestionSave(moved, o, today, [], { ok: true, count: 1 })).toBe('locked');
    expect(planQuestionSave(moved, o, today, [], null)).toBe('locked');
    expect(planQuestionSave(moved, o, today, [], { ok: true, count: 0 })).toBe('write');
  });

  it('the date not moved: no recount is needed, wording edits write', () => {
    const o = q('o', '2026-12-20');
    expect(planQuestionSave({ ...draftFrom(o), question: 'New words' }, o, today, [o], null)).toBe('write');
  });

  it('the FRESH read alone blocks: a clash the dialog never saw', () => {
    expect(planQuestionSave(draft(), null, today, [q('x', '2026-12-10')], null)).toBe('blocked');
    expect(planQuestionSave(draft(), null, today, [q('x', '2026-12-10', { enabled: false })], null)).toBe('write');
    expect(planQuestionSave(draft(), null, today, [], null)).toBe('write');
  });

  it('the save re-judges the past against today at the write: a day that became past blocks', () => {
    expect(planQuestionSave(draft({ date: '2026-12-08' }), null, '2026-12-09', [], null)).toBe('blocked');
    const open = q('o', '2026-12-08');
    expect(planQuestionSave({ ...draftFrom(open), question: 'Edited' }, open, '2026-12-08', [open], null)).toBe('write');
    expect(planQuestionSave({ ...draftFrom(open), question: 'Edited' }, open, '2026-12-09', [open], null)).toBe('blocked');
  });

  it('the header Save is never allowed after a failed (or unfinished) load', () => {
    expect(settingsSaveAllowed('failed', false, true, true)).toBeFalse();
    expect(settingsSaveAllowed('loading', false, true, true)).toBeFalse();
    expect(settingsSaveAllowed('ready', true, true, true)).toBeFalse();
    expect(settingsSaveAllowed('ready', false, false, true)).toBeFalse();
    expect(settingsSaveAllowed('ready', false, true, false)).toBeFalse();
    expect(settingsSaveAllowed('ready', false, true, true)).toBeTrue();
  });
});

describe('EiFlix daily question — delete (fail closed)', () => {
  it('no answers → the native confirm; answers or a failed count → blocked', () => {
    expect(deleteDecision({ ok: true, count: 0 })).toBe('confirm');
    expect(deleteDecision({ ok: true, count: 3 })).toBe('blocked');
    expect(deleteDecision({ ok: false })).toBe('blocked');
    expect(hasAnswers({ ok: false })).toBeTrue();
    expect(hasAnswers({ ok: true, count: 0 })).toBeFalse();
    expect(deleteConfirmText('How are you?')).toBe('Delete "How are you?"?');
  });

  it('the raw aggregate count: a whole number ≥ 0 is a count, anything else is a FAILED count (= has answers)', () => {
    expect(answerCountFrom(0)).toEqual({ ok: true, count: 0 });
    expect(answerCountFrom(12)).toEqual({ ok: true, count: 12 });
    expect(answerCountFrom(BigInt(4))).toEqual({ ok: true, count: 4 });
    for (const bad of [undefined, null, NaN, -1, 1.5, '0', {}]) {
      expect(answerCountFrom(bad)).withContext(String(bad)).toEqual({ ok: false });
      expect(deleteDecision(answerCountFrom(bad))).withContext(String(bad)).toBe('blocked');
    }
  });

  it('never touches _streaks, an empty id or a path', () => {
    expect(() => assertWritableId('_streaks')).toThrow();
    expect(() => assertWritableId(' _streaks ')).toThrow();
    expect(() => assertWritableId('')).toThrow();
    expect(() => assertWritableId(null)).toThrow();
    expect(() => assertWritableId('_streaks/responses/p1')).toThrow();
    expect(assertWritableId('abc123')).toBe('abc123');
  });
});

describe('EiFlix daily question — settings (classify/eiflixstreak)', () => {
  it('the defaults and the 17 wording keys match the apps exactly', () => {
    expect(Object.keys(APP_TEXT_DEFAULTS).length).toBe(12);
    expect(Object.keys(WIDGET_TEXT_DEFAULTS).length).toBe(5);
    expect(TEXT_KEYS.length).toBe(17);
    expect(TEXT_DEFAULTS.title).toBe('Daily Question');
    expect(TEXT_DEFAULTS.streak).toBe('day streak');
    expect(TEXT_DEFAULTS.restoremessage).toBe('Answer the questions you missed to keep your streak going.');
    expect(TEXT_DEFAULTS.error).toBe("Couldn't save your answer. Please try again.");
    expect(TEXT_DEFAULTS.widgetopen).toBe('Tap to answer in EiFlix');
    expect(TEXT_DEFAULTS.widgetsaving).toBe('Saving…');
    expect(TEXT_DEFAULTS.widgetload).toBe("Tap to load today's question");
  });

  it('a missing doc is the first run: the app defaults (StreakSettings.off)', () => {
    const { form } = parseSettings(null);
    expect(form.enabled).toBeFalse();
    expect(form.utcoffsetminutes).toBe(330);
    expect(form.restoreEnabled).toBeFalse();
    expect(form.maxmisseddays).toBe(2);
    expect(form.permonth).toBe(5);
    expect(form.anyday).toEqual([]);
    expect(TEXT_KEYS.every(k => form.texts[k] === '')).toBeTrue();
  });

  it('copies StreakSettings.fromMap: only true is on, Dart ints, string ids trimmed', () => {
    const { form } = parseSettings({
      enabled: 'true', utcoffsetminutes: '345', restore: { enabled: true, maxmisseddays: 3.9, permonth: 'x' },
      restoreanydayusers: [' p1 ', 'p1', '', 7, null, 'p2'],
    });
    expect(form.enabled).toBeFalse();
    expect(form.utcoffsetminutes).toBe(345);
    expect(form.restoreEnabled).toBeTrue();
    expect(form.maxmisseddays).toBe(3);
    expect(form.permonth).toBe(5);
    expect(form.anyday).toEqual(['p1', 'p2']);
    expect(parseSettings({ enabled: true, restore: 'on' }).form.restoreEnabled).toBeFalse();
  });

  it('Dart _int: ints, truncated nums, parsed strings, else the fallback', () => {
    expect(dartInt(330, 1)).toBe(330);
    expect(dartInt(330.9, 1)).toBe(330);
    expect(dartInt(' 12 ', 1)).toBe(12);
    expect(dartInt('-300', 1)).toBe(-300);
    expect(dartInt('12.5', 1)).toBe(1);
    expect(dartInt('abc', 1)).toBe(1);
    expect(dartInt(null, 1)).toBe(1);
    expect(dartInt(true, 1)).toBe(1);
    expect(dartInt(NaN, 1)).toBe(1);
  });

  it('wording: known keys shown; non-strings and unknown keys are not read (never shown, never written)', () => {
    const { form } = parseSettings({ texts: { title: 'Question of the Day', skip: 5, futurekey: 'Later', odd: 3 } });
    expect(form.texts.title).toBe('Question of the Day');
    expect(form.texts.skip).toBe('');
    expect(Object.keys(form.texts).sort()).toEqual([...TEXT_KEYS].sort());
  });

  it('wording values are trimmed; an empty key is absent (= the app default)', () => {
    const { form } = parseSettings({ texts: { title: 'Old', submit: 'Send' } });
    form.texts.title = '';
    form.texts.submit = '  Go  ';
    expect(buildTexts(form.texts)).toEqual({ submit: 'Go' });
  });

  it('the header Save writes only what changed and keeps everything else (unknown fields included)', () => {
    const existing = {
      enabled: false, utcoffsetminutes: 330, somethingelse: 'keep me',
      restore: { enabled: false, maxmisseddays: 2, permonth: 5, extra: 'keep me too' },
      restoreanydayusers: ['p0'],
      texts: { title: 'Old title', streak: 'days in a row' },
    };
    const { form: loaded } = parseSettings(existing);
    const form = cloneForm(loaded);
    form.enabled = true;
    form.texts.title = '';                       // cleared → back to the app default
    form.anyday = ['p1'];
    expect(settingsWrite(loaded, form).fields).toEqual(['enabled', 'restoreanydayusers', 'texts.title', 'updatedat']);
    expect(saveOver(existing, loaded, form)).toEqual({
      enabled: true, utcoffsetminutes: 330, somethingelse: 'keep me',
      restore: { enabled: false, maxmisseddays: 2, permonth: 5, extra: 'keep me too' },
      restoreanydayusers: ['p1'],
      texts: { streak: 'days in a row' },
      updatedat: 'SERVER_TS',
    });
    expect(SETTINGS_MERGE_FIELDS).not.toContain('restore');   // never the whole map: its unknown sub-fields stay
    expect(SETTINGS_MERGE_FIELDS).not.toContain('texts');     // same for texts: key by key
  });

  it('an untouched Save writes the live values back unchanged (master included)', () => {
    const existing = {
      enabled: true, utcoffsetminutes: 345, other: 1,
      restore: { enabled: true, maxmisseddays: 3, permonth: 4, extra: 'x' },
      restoreanydayusers: ['p1', 'p2'],
      texts: { title: 'T', widgetnone: 'N', futurekey: 'F' },
    };
    const { form } = parseSettings(existing);
    expect(settingsWrite(form, cloneForm(form)).fields).toEqual(['updatedat']);
    expect(saveOver(existing, form, cloneForm(form))).toEqual({ ...existing, updatedat: 'SERVER_TS' });
    // and the parse reads every live value as it is (no coercion of the master, the offset or the restore numbers)
    expect(settingsPayload(form)).toEqual({
      enabled: true, utcoffsetminutes: 345, restore: { enabled: true, maxmisseddays: 3, permonth: 4 },
      restoreanydayusers: ['p1', 'p2'], texts: { title: 'T', widgetnone: 'N' },
    });
  });

  it('a stale tab never reverts what someone else changed since its load: the untouched master is not written', () => {
    const atLoad = {
      enabled: false, utcoffsetminutes: 330, restore: { enabled: true, maxmisseddays: 2, permonth: 5 },
      restoreanydayusers: ['p1'], texts: { title: 'Old' },
    };
    const { form: loaded } = parseSettings(atLoad);
    // since the load, someone switched the master on, changed a restore number, added a person and a wording
    const live = {
      ...atLoad, enabled: true, restore: { ...atLoad.restore, permonth: 9 }, restoreanydayusers: ['p1', 'p2'],
      texts: { title: 'Old', answered: 'Done' },
    };
    const next = cloneForm(loaded);
    next.texts.submit = 'Send';
    const w = settingsWrite(loaded, next);
    expect(w.fields).toEqual(['texts.submit', 'updatedat']);
    expect(w.fields).not.toContain('enabled');
    expect(saveOver(live, loaded, next)).toEqual({
      ...live, texts: { title: 'Old', answered: 'Done', submit: 'Send' }, updatedat: 'SERVER_TS',
    });
  });

  it('a cleared wording key is DELETED (the app default comes back); other keys, known or not, stay', () => {
    const existing = { texts: { title: 'Old', submit: 'Send', futurekey: 'Later' } };
    const { form: loaded } = parseSettings(existing);
    const next = cloneForm(loaded);
    next.texts.title = '  ';
    const w = settingsWrite(loaded, next);
    expect(w.fields).toEqual(['texts.title', 'updatedat']);
    expect(w.cleared).toEqual(['title'] as TextKey[]);
    expect(settingsWriteData(w, DELETE, 'TS')['texts']).toEqual({ submit: 'Send', title: DELETE });
    expect(saveOver(existing, loaded, next)).toEqual({ texts: { submit: 'Send', futurekey: 'Later' }, updatedat: 'SERVER_TS' });
  });

  it('a changed wording is written trimmed', () => {
    const { form: loaded } = parseSettings({ texts: { submit: 'Send' } });
    const next = cloneForm(loaded);
    next.texts.submit = '  Go  ';
    expect(saveOver({ texts: { submit: 'Send' } }, loaded, next)).toEqual({ texts: { submit: 'Go' }, updatedat: 'SERVER_TS' });
  });

  it('mask and payload cover each other exactly (a typo in a path would break every save)', () => {
    const loaded = parseSettings(null).form;
    const next: SettingsForm = {
      enabled: true, utcoffsetminutes: 345, restoreEnabled: true, maxmisseddays: 3, permonth: 4, anyday: ['p1'],
      texts: TEXT_KEYS.reduce((acc, k) => ({ ...acc, [k]: `x ${k}` }), {} as Record<TextKey, string>),
    };
    const w = settingsWrite(loaded, next);
    expect(w.fields).toEqual([...SETTINGS_MERGE_FIELDS]);
    expect(leaves(settingsWriteData(w, DELETE, 'TS')).sort()).toEqual([...SETTINGS_MERGE_FIELDS].sort());
    // every key cleared: still every masked path is present (as a delete)
    const back = settingsWrite(next, loaded);
    expect(back.cleared.length).toBe(TEXT_KEYS.length);
    expect(leaves(settingsWriteData(back, DELETE, 'TS')).sort()).toEqual([...SETTINGS_MERGE_FIELDS].sort());
    expect(() => applyMergeFields({}, settingsWriteData(back, DELETE, 'TS'), back.fields)).not.toThrow();
  });

  it('the test merge behaves like the SDK: a masked path missing from the data throws', () => {
    expect(() => applyMergeFields({}, { enabled: true }, ['enabled', 'restore.maxmissed'])).toThrowError(/restore.maxmissed/);
  });

  it('the payload holds the managed fields only', () => {
    const p = settingsPayload(parseSettings(null).form);
    expect(Object.keys(p).sort()).toEqual(['enabled', 'restore', 'restoreanydayusers', 'texts', 'utcoffsetminutes']);
    expect(p['restore']).toEqual({ enabled: false, maxmisseddays: 2, permonth: 5 });
    expect(p['texts']).toEqual({});
  });

  it('restore any day: ids trimmed and kept once, blanks dropped; the same list after cleaning is no change', () => {
    const f = { ...parseSettings(null).form, anyday: [' p1 ', 'p2', 'p1', '', '  '] };
    expect(settingsPayload(f)['restoreanydayusers']).toEqual(['p1', 'p2']);
    const loaded = { ...parseSettings(null).form, anyday: ['p1', 'p2'] };
    expect(changedMergeFields(loaded, f)).toEqual(['updatedat']);
    expect(changedMergeFields(loaded, { ...f, anyday: ['p2', 'p1'] })).toEqual(['restoreanydayusers', 'updatedat']);
  });

  it('a loaded doc is not "Unsaved changes"; an edit is', () => {
    const { form } = parseSettings({ enabled: false, utcoffsetminutes: '330' });
    const print = settingsFingerprint(form);
    const copy = cloneForm(form);
    expect(settingsFingerprint(copy)).toBe(print);
    copy.texts.today = 'Now';
    expect(settingsFingerprint(copy)).not.toBe(print);
    expect(form.texts.today).toBe('');               // the clone does not share the texts map
  });

  it('Save is blocked for restore numbers that are not whole, or below 1 / 0 (Restore on)', () => {
    const f = { ...parseSettings(null).form, restoreEnabled: true };
    expect(checkSettings(f).ok).toBeTrue();
    expect(checkSettings({ ...f, maxmisseddays: 0 }).maxMissedOk).toBeFalse();
    expect(checkSettings({ ...f, maxmisseddays: null }).ok).toBeFalse();
    expect(checkSettings({ ...f, permonth: -1 }).perMonthOk).toBeFalse();
    expect(checkSettings({ ...f, permonth: 0 }).perMonthOk).toBeTrue();
    expect(checkSettings({ ...f, permonth: 2.5 }).ok).toBeFalse();
  });

  it('restore numbers only block Save while Restore is on (their inputs are disabled when it is off)', () => {
    const bad = { ...parseSettings(null).form, maxmisseddays: 0, permonth: -1 };
    expect(checkSettings({ ...bad, restoreEnabled: false })).toEqual({ maxMissedOk: true, perMonthOk: true, offsetOk: true, ok: true });
    const on = checkSettings({ ...bad, restoreEnabled: true });
    expect(on.ok).toBeFalse();
    expect(on.maxMissedOk).toBeFalse();
    expect(on.perMonthOk).toBeFalse();
  });

  it('while Restore is off a bad restore number is never written: the stored value stays', () => {
    const existing = { restore: { enabled: true, maxmisseddays: 3, permonth: 4 } };
    const { form: loaded } = parseSettings(existing);
    const next: SettingsForm = { ...cloneForm(loaded), restoreEnabled: false, maxmisseddays: null, permonth: 6 };
    expect(changedMergeFields(loaded, next)).toEqual(['restore.enabled', 'restore.permonth', 'updatedat']);
    expect(saveOver(existing, loaded, next)).toEqual({ restore: { enabled: false, maxmisseddays: 3, permonth: 6 }, updatedat: 'SERVER_TS' });
  });

  it('the time zone select is as drawn, plus a stored value that is none of those', () => {
    expect(zoneOptions(330).map(z => z.label)).toEqual(['UTC+05:00', 'UTC+05:30 · India', 'UTC+05:45']);
    expect(zoneOptions(0).map(z => z.value)).toEqual([0, 300, 330, 345]);
    expect(offsetLabel(-300)).toBe('UTC-05:00');
    expect(offsetLabel(345)).toBe('UTC+05:45');
  });
});

describe('EiFlix daily question — restore any day people', () => {
  const people: Person[] = [
    { id: 'p1', name: 'Rohan Mehta', email: 'rohan.m@example.com' },
    { id: 'p2', name: 'Rohini Das', email: 'rohini.d@example.com' },
    { id: 'p3', name: '', email: 'x@roh.example.com' },
    { id: 'p4', name: 'Meera Iyer', email: 'meera@example.com' },
  ];

  it('searches name or email, case-insensitive, leaves out the people already picked, caps the list', () => {
    expect(searchPeople(people, 'ROH', []).map(p => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(searchPeople(people, 'roh', ['p1']).map(p => p.id)).toEqual(['p2', 'p3']);
    expect(searchPeople(people, 'roh', [], 2).length).toBe(2);
    expect(searchPeople(people, '   ', [])).toEqual([]);
    expect(searchPeople(people, 'zzz', [])).toEqual([]);
  });

  it('a chip shows the name and email; the id only when the person is not found', () => {
    const byId = new Map(people.map(p => [p.id, p]));
    expect(chipFor('p4', byId)).toEqual({ main: 'Meera Iyer', sub: 'meera@example.com' });
    expect(chipFor('p3', byId)).toEqual({ main: 'x@roh.example.com', sub: '' });
    expect(chipFor('gone', byId)).toEqual({ main: 'gone', sub: '' });
  });
});
