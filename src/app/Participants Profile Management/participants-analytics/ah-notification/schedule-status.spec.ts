import { MISSED_AFTER_MINUTES, missedDueAt, savedStatus } from './schedule-status';

// The saved table's "Missed" mark (2026-12-18): still scheduled, not sent, and more than 30 minutes past its time —
// the same 30 minutes the cloud function's 5-minute job still catches up.
describe('schedule-status missedDueAt', () => {
  const now = new Date('2026-12-18T10:00:00Z');
  const ago = (min: number) => new Date(now.getTime() - min * 60 * 1000);

  it('uses the same 30 minutes as the cloud function', () => {
    expect(MISSED_AFTER_MINUTES).toBe(30);
  });

  it('marks a scheduled, unsent notification more than 30 minutes overdue, with its due time', () => {
    expect(missedDueAt({ schedule: true, sent: false, scheduledat: ago(31) }, now)).toEqual(ago(31));
    // Firestore Timestamps as the table gets them.
    const ts = { toDate: () => ago(120) };
    expect(missedDueAt({ schedule: true, sent: false, scheduledat: ts }, now)).toEqual(ago(120));
    expect(missedDueAt({ schedule: true, scheduledat: { seconds: ago(60).getTime() / 1000 } }, now)).toEqual(ago(60));
  });

  it('does not mark one the job can still send, or one in the future', () => {
    expect(missedDueAt({ schedule: true, sent: false, scheduledat: ago(29) }, now)).toBeNull();
    expect(missedDueAt({ schedule: true, sent: false, scheduledat: ago(-60) }, now)).toBeNull();
  });

  it('does not mark one that was sent, turned off, or never scheduled', () => {
    expect(missedDueAt({ schedule: false, sent: true, scheduledat: ago(120) }, now)).toBeNull();
    expect(missedDueAt({ schedule: true, sent: true, scheduledat: ago(120) }, now)).toBeNull();
    expect(missedDueAt({ schedule: false, sent: false, scheduledat: ago(120) }, now)).toBeNull();
    expect(missedDueAt({ title: 'saved only' }, now)).toBeNull();
    expect(missedDueAt(null, now)).toBeNull();
  });
});

describe('schedule-status savedStatus', () => {
  const now = new Date('2026-12-18T10:00:00Z');
  const at = (min: number) => new Date(now.getTime() + min * 60 * 1000);

  it('missed: scheduled, unsent, more than 30 minutes overdue — with its due time', () => {
    expect(savedStatus({ schedule: true, sent: false, scheduledat: at(-120) }, now)).toEqual({ kind: 'missed', at: at(-120) });
  });

  it('scheduled: waiting, or due within the last 30 minutes (the job still sends it)', () => {
    expect(savedStatus({ schedule: true, sent: false, scheduledat: at(60) }, now)).toEqual({ kind: 'scheduled', at: at(60) });
    expect(savedStatus({ schedule: true, scheduledat: at(-5) }, now)).toEqual({ kind: 'scheduled', at: at(-5) });
  });

  it('sent: the job sent it, with when', () => {
    expect(savedStatus({ schedule: false, sent: true, scheduledat: at(-120), sentat: { toDate: () => at(-118) } }, now))
      .toEqual({ kind: 'sent', at: at(-118) });
  });

  it('saved: only saved, or its schedule was turned off', () => {
    expect(savedStatus({ title: 'x' }, now)).toEqual({ kind: 'saved', at: null });
    expect(savedStatus({ schedule: false, sent: false, scheduledat: at(-120) }, now)).toEqual({ kind: 'saved', at: null });
  });
});
