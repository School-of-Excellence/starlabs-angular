import * as L from "./sas-logic";
import {
  resolveViewRole, unionMinutes, bookedMinutes, hoursSummary, previewSlots, apptStatus,
  windowState, periodOf, shiftPeriod, overlapsAny, AvailWindow, Appt, NO_SHOW_REASON,
  openMinutes, availStatus, windowLabel, windowStatus, availableViews,
  fmtHours, scopeWindow, apptMatches, windowMatchesBooked, dayColumns, joinOpen, Slot, groupColumns, JointIndex, collapseJoint,
  isNoShow, cancelLabel, sessionCal, windowCal, windowShown, CAL_STATUSES, summaryHours,
} from './sas-logic';

const T = (h: number, m = 0) => new Date(2026, 8, 28, h, m);

const win = (over: Partial<AvailWindow> = {}): AvailWindow => ({
  id: 'w', profileId: 'p', start: T(9), end: T(12), typeIds: ['a', 'b'], slots: [], ...over,
});

const appt = (over: Partial<Appt> = {}): Appt => ({
  id: 'x', start: T(9), end: T(10), attended: false, cancelled: false, cancelledReason: null,
  hostIds: ['p'], participantId: 'c', typeId: 'a', productId: null, zoomUrl: null, ...over,
});

describe('sas-logic', () => {
  describe('resolveViewRole', () => {
    const po = { productowner: ['EIS'] };
    it('ranks Mentor (with a product) above A&H above CW', () => {
      expect(resolveViewRole({ eis: true, mentor: true, scheduler: true, ...po })).toBe('mentor');
      expect(resolveViewRole({ admin: true, mentor: true, ...po })).toBe('mentor');
      expect(resolveViewRole({ eis: true, ah: true })).toBe('ah');
      expect(resolveViewRole({ eis: true, mentor: true, ...po })).toBe('mentor');
      expect(resolveViewRole({ changeagent: true })).toBe('cw');
      expect(resolveViewRole({ journeycoach: true })).toBe('cw');
    });
    it('opens a mentor with no product on their next view, or Mentor if it is their only one', () => {
      expect(resolveViewRole({ mentor: true })).toBe('mentor');
      expect(resolveViewRole({ mentor: true, productowner: [] })).toBe('mentor');
      expect(resolveViewRole({ mentor: true, admin: true })).toBe('ah');
      expect(resolveViewRole({ mentor: true, eis: true })).toBe('cw');
      expect(resolveViewRole({ eis: true, productowner: ['EIS'] })).toBe('cw');
    });
    it('offers every view the user holds a role for, Mentor first', () => {
      expect(availableViews({ eis: true, scheduler: true, mentor: true })).toEqual(['mentor', 'ah', 'cw']);
      expect(availableViews({ changeagent: true })).toEqual(['cw']);
      expect(availableViews({ tester: true, journeycoach: true })).toEqual(['ah', 'cw']);
      expect(availableViews({ participant: true })).toEqual([]);
    });
    it('treats every A&H key as A&H', () => {
      for (const k of ['admin', 'ah', 'ahmember', 'developer', 'tester', 'scheduler']) {
        expect(resolveViewRole({ [k]: true })).toBe('ah');
      }
    });
    it('returns null with no scheduling role', () => {
      expect(resolveViewRole({ participant: true })).toBeNull();
      expect(resolveViewRole(null)).toBeNull();
    });
  });

  describe('unionMinutes', () => {
    it('counts overlapping time once', () => {
      expect(unionMinutes([{ start: T(9), end: T(10) }, { start: T(9, 30), end: T(10, 30) }])).toBe(90);
    });
    it('adds disjoint intervals', () => {
      expect(unionMinutes([{ start: T(9), end: T(10) }, { start: T(11), end: T(12) }])).toBe(120);
    });
  });

  describe('bookedMinutes', () => {
    it('does not double count one booking echoed across two type arrays', () => {
      const w = win({ slots: [
        { typeId: 'a', start: T(9), end: T(10), booked: true, available: false },
        { typeId: 'b', start: T(9), end: T(10), booked: true, available: false },
        { typeId: 'a', start: T(10), end: T(11), booked: false, available: true },
      ] });
      expect(bookedMinutes(w)).toBe(60);
    });
  });

  describe('hoursSummary', () => {
    it('uses window hours for available and delivered ÷ available for utilisation', () => {
      const w = win({ slots: [{ typeId: 'a', start: T(9), end: T(10), booked: true, available: false }] });
      const h = hoursSummary([w], [
        appt({ attended: true }),
        appt({ id: 'y', cancelled: true, cancelledReason: NO_SHOW_REASON }),
        appt({ id: 'z', cancelled: true, cancelledReason: 'Cancelled By Client' }),
      ]);
      expect(h.availMin).toBe(180);
      expect(h.bookedMin).toBe(60);
      expect(h.deliveredMin).toBe(60);
      expect(h.unutilisedMin).toBe(120);
      expect(Math.round(h.pct)).toBe(33);
      expect(h.cancelledMin).toBe(120);   // a no-show is a cancellation
    });
    it('is 0% with no availability', () => {
      expect(hoursSummary([], [appt({ attended: true })]).pct).toBe(0);
    });
  });

  describe('previewSlots (mirrors computeSlot)', () => {
    it('offers a start every 30 minutes that fits the duration', () => {
      const r = previewSlots(T(9), T(11), [{ id: 'a', duration: 60 }]);
      expect(r['a'].map(s => s.start.getHours() * 60 + s.start.getMinutes())).toEqual([540, 570, 600]);
    });
    it('cuts exactly one slot when the window is one duration long (static slots)', () => {
      for (const d of [15, 45, 60, 120]) {
        const r = previewSlots(T(9), new Date(T(9).getTime() + d * 60000), [{ id: 'a', duration: d }]);
        expect(r['a'].length).withContext(d + ' min').toBe(1);
      }
    });
    it('offers nothing when the type is longer than the window', () => {
      expect(previewSlots(T(9), T(10), [{ id: 'a', duration: 120 }])['a'].length).toBe(0);
    });
  });

  describe('apptStatus', () => {
    const now = T(11);
    it('derives each status', () => {
      expect(apptStatus(appt({ attended: true }), now)).toBe('Completed');
      expect(apptStatus(appt({ cancelled: true, cancelledReason: NO_SHOW_REASON }), now)).toBe('Cancelled');
      expect(apptStatus(appt({ cancelled: true }), now)).toBe('Cancelled');
      expect(apptStatus(appt(), now)).toBe('Pending');
      expect(apptStatus(appt({ start: T(10, 30), end: T(11, 30) }), now)).toBe('In session');
      expect(apptStatus(appt({ start: T(13), end: T(14) }), now)).toBe('Booked');
    });
  });

  describe('windowState', () => {
    it('is open while a future slot is free, unused once past with no bookings', () => {
      const slots = [{ typeId: 'a', start: T(10), end: T(11), booked: false, available: true }];
      expect(windowState(win({ slots }), T(9))).toBe('open');
      expect(windowState(win({ slots }), T(13))).toBe('unused');
    });
  });

  describe('openMinutes and availStatus', () => {
    const now = T(8);
    // 9–12 window, one 2-hour type: 9–11 booked, 10–12 closed by it, so nothing is bookable.
    const full = win({ slots: [
      { typeId: 'a', start: T(9), end: T(11), booked: true, available: false },
      { typeId: 'a', start: T(10), end: T(12), booked: false, available: false },
    ] });
    const open = win({ id: 'o', slots: [
      { typeId: 'a', start: T(9), end: T(10), booked: false, available: true },
      { typeId: 'b', start: T(9), end: T(10), booked: false, available: true },
    ] });

    it('counts only bookable slot time, overlap once', () => {
      expect(openMinutes(full, now)).toBe(0);
      expect(openMinutes(open, now)).toBe(60);
    });
    it('never says Fully booked while there is open time', () => {
      expect(availStatus([open, full], [], now)).toBe('Available');
      expect(availStatus([full], [], now)).toBe('Fully booked');
      expect(availStatus([], [], now)).toBe('No availability');
      expect(availStatus([open], [appt({ start: T(7, 30), end: T(8, 30) })], now)).toBe('In session');
    });
  });

  describe('windowLabel', () => {
    it('reads Partly booked when one start time is taken and another is free', () => {
      // 12:00–13:00 window, 30-minute type: 12:00 booked, 12:30 free (the Vignesh case).
      const w = win({ start: T(12), end: T(13), slots: [
        { typeId: 'a', start: T(12), end: T(12, 30), booked: true, available: false },
        { typeId: 'a', start: T(12, 30), end: T(13), booked: false, available: true },
      ] });
      expect(windowLabel(w, T(11))).toBe('Partly booked');
      expect(openMinutes(w, T(11))).toBe(30);
      expect(windowLabel(w, T(12, 45))).toBe('Fully booked');
    });
  });

  describe('windowStatus (operator rules)', () => {
    const w = (end: number) => win({ start: T(9), end: T(end), slots: [
      { typeId: 'a', start: T(9), end: T(10), booked: true, available: false },
      { typeId: 'a', start: T(10), end: T(11), booked: false, available: true },
    ] });
    it('marks a past, booked, unmarked session as To close', () => {
      expect(windowStatus(w(11), [appt()], T(12))).toBe('To close');
      expect(windowStatus(w(12), [appt()], T(10, 30))).toBe('To close');
    });
    it('is Completed when every live booking is marked completed', () => {
      expect(windowStatus(w(11), [appt({ attended: true }), appt({ id: 'c', cancelled: true })], T(12))).toBe('Completed');
    });
    it('is Cancelled / Unused for a past window without live bookings', () => {
      expect(windowStatus(w(11), [appt({ cancelled: true })], T(12))).toBe('Cancelled');
      expect(windowStatus(w(11), [], T(12))).toBe('Unused');
    });
    it('reads the booking state of a window that is still running or ahead', () => {
      expect(windowStatus(w(11), [appt()], T(8))).toBe('Partly booked');
      expect(windowStatus(w(11), [], T(8))).toBe('Open for booking');
      expect(windowStatus(w(11), [appt({ start: T(9), end: T(10) })], T(10, 15))).toBe('To close');
    });
  });

  describe('period', () => {
    it('starts a week on Monday and a month on the 1st', () => {
      const p = periodOf('week', new Date(2026, 8, 30));
      expect(p.from.getDay()).toBe(1);
      expect(periodOf('month', new Date(2026, 8, 30)).from.getDate()).toBe(1);
      expect(shiftPeriod(p, 1).from.getDate()).toBe(new Date(2026, 9, 5).getDate());
    });
  });

  describe('round 1 (2026-10-01)', () => {
    const sl = (typeId: string, h: number, m: number, len: number, booked = false): Slot =>
      ({ typeId, start: T(h, m), end: new Date(T(h, m).getTime() + len * 60000), booked, available: !booked });

    it('fmtHours reads as minutes and hours, never decimals or days', () => {
      expect(fmtHours(0)).toBe('0 min');
      expect(fmtHours(50)).toBe('50 min');
      expect(fmtHours(60)).toBe('1h');
      expect(fmtHours(70)).toBe('1h 10m');
      expect(fmtHours(1590)).toBe('26h 30m');
    });

    it('a Day period is one day and moves a day at a time', () => {
      const d = periodOf('day', new Date(2026, 8, 30, 15));
      expect(d.from.getTime()).toBe(new Date(2026, 8, 30).getTime());
      expect(d.to.getTime()).toBe(new Date(2026, 9, 1).getTime());
      expect(shiftPeriod(d, 1).from.getTime()).toBe(new Date(2026, 9, 1).getTime());
      expect(shiftPeriod(d, -1).from.getTime()).toBe(new Date(2026, 8, 29).getTime());
    });

    it('scopeWindow keeps only the picked types and trims the time to their slots', () => {
      const w = win({ slots: [sl('a', 9, 0, 60), sl('a', 9, 30, 60), sl('b', 11, 0, 30)] });
      const a = scopeWindow(w, ['a'])!;
      expect(a.typeIds).toEqual(['a']);
      expect(a.slots.length).toBe(2);
      expect(a.start.getTime()).toBe(T(9).getTime());
      expect(a.end.getTime()).toBe(T(10, 30).getTime());
      expect(scopeWindow(w, ['zzz'])).toBeNull();
      expect(scopeWindow(w, null)).toBe(w);
    });

    it('apptMatches checks type, and product when the session has one', () => {
      const f = { productId: 'P1', typeIds: ['a'], booked: 'all' as const };
      expect(apptMatches(appt({ typeId: 'a', productId: 'P1' }), f)).toBeTrue();
      expect(apptMatches(appt({ typeId: 'a', productId: 'P2' }), f)).toBeFalse();
      expect(apptMatches(appt({ typeId: 'b', productId: 'P1' }), f)).toBeFalse();
      expect(apptMatches(appt({ typeId: 'a', productId: null }), f)).toBeTrue();
    });

    it('windowMatchesBooked: booked = holds a booking, not booked = still bookable', () => {
      const w = win({ slots: [sl('a', 9, 0, 60, true), sl('a', 10, 0, 60)] });
      expect(windowMatchesBooked(w, 'booked', T(8))).toBeTrue();
      expect(windowMatchesBooked(w, 'open', T(8))).toBeTrue();
      expect(windowMatchesBooked(w, 'open', T(10, 30))).toBeFalse();
    });

    it('dayColumns lists open and booked slots per type, hiding blocked ones', () => {
      const blocked: Slot = { ...sl('a', 9, 30, 60), available: false };
      const w = win({ slots: [sl('a', 9, 0, 60, true), blocked, sl('a', 10, 0, 60), sl('b', 9, 0, 30)] });
      const cols = dayColumns([w], [appt({ id: 's1', start: T(9), end: T(10), typeId: 'a' })], T(8));
      const a = cols.find(c => c.typeId === 'a')!;
      expect(a.entries.map(e => e.start.getHours() + ':' + e.start.getMinutes())).toEqual(['9:0', '10:0']);
      expect(a.entries[0].appt?.id).toBe('s1');
      expect(cols.find(c => c.typeId === 'b')!.entries.length).toBe(1);
      expect(dayColumns([w], [], T(8), 'booked').map(c => c.typeId)).toEqual(['a']);
    });

    it('joinOpen: from 5 minutes before the start until the end', () => {
      const a = appt({ start: T(10), end: T(11) });
      expect(joinOpen(a, T(9, 54))).toBeFalse();
      expect(joinOpen(a, T(9, 55))).toBeTrue();
      expect(joinOpen(a, T(10, 59))).toBeTrue();
      expect(joinOpen(a, T(11))).toBeFalse();
    });
  });

  describe('round 2 (2026-10-05)', () => {
    const sl = (typeId: string, h: number, booked = false): Slot =>
      ({ typeId, start: T(h), end: T(h + 1), booked, available: !booked });

    it('a collaborative session fills the booked slot of every host', () => {
      const a = win({ id: 'wa', profileId: 'diag', typeIds: ['a'], slots: [sl('a', 9, true)] });
      const b = win({ id: 'wb', profileId: 'impl', typeIds: ['a'], slots: [sl('a', 9, true)] });
      const s = appt({ id: 'joint', start: T(9), end: T(10), typeId: 'a', hostIds: ['diag', 'impl'] });
      const entries = dayColumns([a, b], [s], T(8))[0].entries;
      expect(entries.length).toBe(2);
      expect(entries.every(e => e.appt?.id === 'joint')).toBeTrue();
    });

    it('groupColumns: by type ordered by label, or one list in time order', () => {
      const w = win({ slots: [sl('b', 9), sl('a', 10), sl('a', 8)] });
      const cols = dayColumns([w], [], T(7));
      const label = (id: string) => ({ a: 'Zeta', b: 'Alpha' } as any)[id];
      expect(groupColumns(cols, 'type', label).map(c => c.typeId)).toEqual(['b', 'a']);
      const time = groupColumns(cols, 'time', label);
      expect(time.length).toBe(1);
      expect(time[0].typeId).toBe('');
      expect(time[0].entries.map(e => e.start.getHours())).toEqual([8, 9, 10]);
    });
  });

  describe('joint delivery types', () => {
    const sl = (h: number, booked = false): Slot => ({ typeId: 'j', start: T(h), end: T(h + 1), booked, available: !booked });
    const types = new Map([['j', { roles: ['r/diag', 'r/impl'], eis: { 'r/diag': ['anu'], 'r/impl': ['ravi', 'kim'] } }]]);
    const wins = [
      win({ id: 'a', profileId: 'anu', typeIds: ['j'], slots: [sl(9), sl(10), sl(11)] }),
      win({ id: 'r', profileId: 'ravi', typeIds: ['j'], slots: [sl(9), sl(11, true)] }),
      win({ id: 'k', profileId: 'kim', typeIds: ['j'], slots: [sl(9)] }),
    ];
    const idx = new JointIndex(types, wins, T(8));

    it('pairs a slot with every partner free at the same start', () => {
      expect(idx.isJoint('j')).toBeTrue();
      expect(idx.partners('j', T(9), 'anu').sort()).toEqual(['kim', 'ravi']);
      expect(idx.teams('j', T(9)).length).toBe(2);
    });
    it('says which role a slot is waiting for', () => {
      expect(idx.partners('j', T(10), 'anu')).toEqual([]);
      expect(idx.missing('j', T(10), 'anu')).toEqual(['r/impl']);
      expect(idx.uncovered('j', T(11))).toEqual(['r/impl']);      // ravi is booked at 11
    });
    it('collapseJoint shows each time once for everyone free, and puts joint columns last', () => {
      const cols = dayColumns(wins, [], T(8));
      const out = collapseJoint([{ typeId: 'x', entries: [] }, ...cols], idx);
      expect(out.map(c => c.typeId)).toEqual(['x', 'j']);
      const nine = out[1].entries.filter(e => e.start.getHours() === 9);
      expect(nine.length).toBe(1);
      expect(nine[0].members!.sort()).toEqual(['anu', 'kim', 'ravi']);
    });
  });

  it('overlapsAny matches the existing availability rule', () => {
    expect(overlapsAny(T(10), T(11), [{ start: T(9), end: T(12) }])).toBeTrue();
    expect(overlapsAny(T(12), T(13), [{ start: T(9), end: T(12) }])).toBeFalse();
  });

  /* Calendar changes from Muskan's review (2026-11-23). */
  describe('summaryHours (operator, 2026-11-24)', () => {
    const now = T(13);
    // Two 3h windows = 6h. Sessions: 1h completed, 1h cancelled (no-show), 1h ended unmarked, 1h upcoming.
    const wins = [win({ start: T(9), end: T(12) }), win({ id: 'w2', start: T(12), end: T(15) })];
    const appts = [
      appt({ id: 'd', start: T(9), end: T(10), attended: true }),
      appt({ id: 'c', start: T(10), end: T(11), cancelled: true, cancelledReason: NO_SHOW_REASON }),
      appt({ id: 'p', start: T(11), end: T(12) }),
      appt({ id: 'u', start: T(13, 30), end: T(14, 30) }),
    ];
    it('splits the total into four parts that add up', () => {
      const s = summaryHours(wins, appts, now);
      expect(s.totalMin).toBe(360);
      expect([s.bookedMin, s.notBookedMin, s.deliveredMin, s.cancelledMin]).toEqual([120, 120, 60, 60]);
      expect(s.bookedMin + s.notBookedMin + s.deliveredMin + s.cancelledMin).toBe(s.totalMin);
      expect([s.booked, s.pending, s.pendingMin, s.completed, s.cancelled]).toEqual([2, 1, 60, 1, 1]);
      expect(Math.round(s.pct)).toBe(17);                 // 1h of 6h
    });
    it('counts a joint session once per specialist in the all-specialists view', () => {
      const joint = [appt({ id: 'j', start: T(9), end: T(10), attended: true, hostIds: ['p', 'q'] })];
      expect(summaryHours(wins, joint, now).deliveredMin).toBe(60);
      expect(summaryHours(wins, joint, now, true).deliveredMin).toBe(120);
    });
    it('never shows a negative Not booked', () => {
      expect(summaryHours([win({ start: T(9), end: T(10) })], appts, now).notBookedMin).toBe(0);
    });
  });

  describe('cancelled card label', () => {
    it('names a no-show, case and spaces aside, and nothing else', () => {
      expect(cancelLabel(appt({ cancelled: true, cancelledReason: NO_SHOW_REASON }))).toBe('Cancelled · no-show');
      expect(cancelLabel(appt({ cancelled: true, cancelledReason: " client didn't show up " }))).toBe('Cancelled · no-show');
      // The fixed Update Status texts say who cancelled (operator, 2026-12-11); free text says nothing.
      expect(cancelLabel(appt({ cancelled: true, cancelledReason: 'Cancelled By Client' }))).toBe('Cancelled by participant');
      expect(cancelLabel(appt({ cancelled: true, cancelledReason: 'Travel' }))).toBe('Cancelled');
      expect(cancelLabel(appt({ cancelled: true }))).toBe('Cancelled');
      expect(isNoShow(appt({ cancelledReason: NO_SHOW_REASON }))).toBeFalse();   // not cancelled: not a no-show
    });
  });

  describe('calendar status filter', () => {
    const now = T(11);
    it('puts each session in one status', () => {
      expect(sessionCal(appt({ attended: true }), now)).toBe('done');
      expect(sessionCal(appt({ cancelled: true, cancelledReason: NO_SHOW_REASON }), now)).toBe('noshow');
      expect(sessionCal(appt({ cancelled: true, cancelledReason: 'Cancelled By Client' }), now)).toBe('cancel');
      expect(sessionCal(appt(), now)).toBe('pending');
      expect(sessionCal(appt({ start: T(10, 30), end: T(11, 30) }), now)).toBe('live');
      expect(sessionCal(appt({ start: T(13), end: T(14) }), now)).toBe('booked');
    });
    it('reads a window on its own as open or unused', () => {
      expect(windowCal('open')).toBe('open');
      expect(windowCal('full')).toBe('unused');
      expect(windowCal('ended')).toBe('unused');
      expect(windowCal('unused')).toBe('unused');
    });
    it('shows a window only while it is open or never held a session', () => {
      expect(windowShown('open', 2)).toBeTrue();
      expect(windowShown('full', 0)).toBeTrue();
      expect(windowShown('unused', 0)).toBeTrue();
      expect(windowShown('full', 1)).toBeFalse();
      expect(windowShown('ended', 1)).toBeFalse();
      expect(windowShown('unused', 1)).toBeFalse();   // only a cancelled session in it: the red card shows the time
    });
    it('lists every status once, in legend order', () => {
      expect(CAL_STATUSES.map(s => s.key)).toEqual(['open', 'wait', 'booked', 'live', 'done', 'pending', 'noshow', 'cancel', 'unused']);
    });
  });
});

/* ---------- Design round 3: cancel and the time it frees (operator, 2026-12-04) ---------- */
describe('cancel rules (design round 3)', () => {
  const base = { hostIds: ['s1'], participantId: 'p1' };
  const t = (h: number, m = 0) => new Date(2026, 11, 8, h, m);
  const A = (over: any = {}): any => ({ id: 'a', start: t(10), end: t(11), attended: false, cancelled: true, cancelledReason: null,
    typeId: 'c', productId: null, zoomUrl: null, ...base, ...over });

  it('labels who cancelled from the stored id', () => {
    expect(L.cancelKind({ ...base, cancelledBy: 'p1' })).toBe('participant');
    expect(L.cancelKind({ ...base, cancelledBy: 's1' })).toBe('specialist');
    expect(L.cancelKind({ ...base, cancelledBy: 'x' })).toBe('ah');
    expect(L.cancelKind({ ...base, cancelledBy: null })).toBeNull();
    expect(L.cancelLabel(A({ cancelledBy: 'x' }))).toBe('Cancelled by A&H team');
    expect(L.cancelLabel(A({ cancelledBy: 'p1' }))).toBe('Cancelled by participant');
    expect(L.cancelLabel(A())).toBe('Cancelled');
    expect(L.cancelLabel(A({ cancelledBy: 'p1', rescheduledTo: 'b' }))).toBe('Rescheduled');
    expect(L.cancelLabel(A({ cancelledBy: 'p1', cancelledReason: L.NO_SHOW_REASON }))).toBe('Cancelled · no-show');
  });

  it('participant and A&H reopen the time; specialist and late cancels keep it closed', () => {
    expect(L.reopensTime('participant', t(10), t(9))).toBeTrue();
    expect(L.reopensTime('ah', t(10), t(9))).toBeTrue();
    expect(L.reopensTime('specialist', t(10), t(9))).toBeFalse();
    expect(L.reopensTime('participant', t(10), t(9, 31))).toBeFalse();     // within 30 minutes
    expect(L.keepsTimeClosed(A({ cancelledBy: 's1', cancelledOn: t(8) }))).toBeTrue();
    expect(L.keepsTimeClosed(A({ cancelledBy: 'p1', cancelledOn: t(8) }))).toBeFalse();
    expect(L.keepsTimeClosed(A({ cancelledBy: 'p1', cancelledOn: t(9, 45) }))).toBeTrue();
    expect(L.keepsTimeClosed(A({ cancelledBy: null }))).toBeFalse();       // old cancels have no record
  });

  it('joint session: a specialist cancel keeps only their own time closed; the partner gets it back (round-3 test run)', () => {
    expect(L.reopensTime('specialist', t(10), t(9), 's2', 's1')).toBeTrue();     // s2's availability, s1 cancelled
    expect(L.reopensTime('specialist', t(10), t(9), 's1', 's1')).toBeFalse();
    expect(L.reopensTime('specialist', t(10), t(9, 45), 's2', 's1')).toBeFalse(); // late: closed for everyone
    const joint = A({ hostIds: ['s1', 's2'], cancelledBy: 's1', cancelledOn: t(8) });
    expect(L.keepsTimeClosed(joint, 's1')).toBeTrue();
    expect(L.keepsTimeClosed(joint, 's2')).toBeFalse();
  });

  it('the label names who cancelled when a name is known', () => {
    const name = (id: string) => ({ s1: 'Saravanan A', p1: 'Srinivasan N' } as any)[id] ?? '—';
    expect(L.cancelLabel(A({ cancelledBy: 's1' }), name)).toBe('Cancelled by Saravanan A (specialist)');
    expect(L.cancelLabel(A({ cancelledBy: 'p1' }), name)).toBe('Cancelled by Srinivasan N (participant)');
    expect(L.cancelLabel(A({ cancelledBy: 'x' }), name)).toBe('Cancelled by A&H team');      // unknown name
  });

  it('slot views can list cancelled sessions at their time (only with Booked / Not booked off)', () => {
    const c = A({ cancelledBy: 'p1' });
    expect(L.dayColumns([], [c], t(8))).toEqual([]);
    expect(L.dayColumns([], [c], t(8), 'all', true)[0].entries.map(e => e.appt!.id)).toEqual(['a']);
    expect(L.dayColumns([], [c], t(8), 'booked', true)).toEqual([]);
  });

  // Disha 10:00–13:00: EI 30 min and Consultation 1 hr, both cut every 30 minutes.
  const slot = (s: Date, e: Date, booked = false, available = true) => ({ slotstart: s, slotend: e, booked, available });
  const lists = () => ({
    ei: [slot(t(10), t(10, 30), false, false), slot(t(10, 30), t(11), false, false), slot(t(11), t(11, 30), true, false), slot(t(11, 30), t(12))],
    c: [slot(t(10), t(11), true, false), slot(t(10, 30), t(11, 30), false, false), slot(t(11), t(12), false, false)],
  });

  it('participant cancel reopens the overlapping slots, but never one another booking still covers (no double booking)', () => {
    // Consultation 10:00–11:00 cancelled; EI 11:00–11:30 is still booked.
    const out = L.releaseSlots(lists(), { typeId: 'c', index: 0 }, { reopen: true, stillBooked: false, blockers: [] });
    expect(out['c'][0]).toEqual(jasmine.objectContaining({ booked: false, available: true }));
    expect(out['ei'][0].available).toBeTrue();
    expect(out['ei'][1].available).toBeTrue();
    expect(out['c'][1].available).toBeFalse();     // 10:30–11:30 overlaps the EI 11:00 booking: stays closed
    expect(out['ei'][2]).toEqual(jasmine.objectContaining({ booked: true, available: false }));
  });

  it('specialist cancel frees the booking but keeps the time closed', () => {
    const out = L.releaseSlots(lists(), { typeId: 'c', index: 0 }, { reopen: false, stillBooked: false, blockers: [] });
    expect(out['c'][0]).toEqual(jasmine.objectContaining({ booked: false, available: false }));
    expect(out['ei'][0].available).toBeFalse();
    expect(out['ei'][1].available).toBeFalse();
  });

  it('a time a specialist took out earlier stays closed when a nearby session is cancelled', () => {
    const out = L.releaseSlots(lists(), { typeId: 'c', index: 0 }, { reopen: true, stillBooked: false, blockers: [{ start: t(10, 30), end: t(11) }] });
    expect(out['ei'][0].available).toBeTrue();
    expect(out['ei'][1].available).toBeFalse();
  });

  it('a group session with others still in it stays booked and keeps its neighbours closed', () => {
    const out = L.releaseSlots(lists(), { typeId: 'c', index: 0 }, { reopen: true, stillBooked: true, blockers: [] });
    expect(out['c'][0]).toEqual(jasmine.objectContaining({ booked: true, available: true }));
    expect(out['ei'][0].available).toBeFalse();
  });

  it('never adds or removes a slot (bookings point at them by index)', () => {
    const before = lists(), out = L.releaseSlots(before, { typeId: 'c', index: 0 }, { reopen: true, stillBooked: false, blockers: [] });
    expect(out['ei'].length).toBe(before['ei'].length);
    expect(out['c'].length).toBe(before['c'].length);
  });

  it('No-show hours are part of cancelled hours', () => {
    const h = L.hoursSummary([], [A({ cancelledReason: L.NO_SHOW_REASON }), A({ id: 'b' })]);
    expect(h.cancelledMin).toBe(120);
    expect(h.noShowMin).toBe(60);
  });
});
