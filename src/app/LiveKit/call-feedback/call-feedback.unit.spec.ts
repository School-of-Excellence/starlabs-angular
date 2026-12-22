// call-feedback.unit.spec.ts — who is asked for call feedback, and what is stored
// (plan 2026-12-05-specialist-call-feedback).
//
// WHY UNIT: the rules live in data, not in the screen. A participant must never be asked; a host who was in
// the call for less than a minute (or never connected on this page) must not be asked; a rejoin must pre-fill
// from whatever the room doc holds, including junk written by an older build; and issues only make sense for
// a low rating.

import { earlierAnswers, feedbackEntry, feedbackRows, shouldAskFeedback } from './call-feedback';

const T0 = 1_000_000;

describe('call feedback', () => {
  it('CFB-01 asks a host who was in the call for a minute or more', () => {
    expect(shouldAskFeedback(true, T0, T0 + 60_000)).toBeTrue();
    expect(shouldAskFeedback(true, T0, T0 + 30 * 60_000)).toBeTrue();
  });

  it('CFB-02 never asks a participant', () => {
    expect(shouldAskFeedback(false, T0, T0 + 30 * 60_000)).toBeFalse();
  });

  it('CFB-03 does not ask a host under a minute, or one who never connected on this page', () => {
    expect(shouldAskFeedback(true, T0, T0 + 59_999)).toBeFalse();
    expect(shouldAskFeedback(true, 0, T0)).toBeFalse();
  });

  it('CFB-04 pre-fills from the host\'s own earlier answer only', () => {
    const fb = { h1: { rating: 2, issues: ['echo', 'bogus'], comment: 'bad line' }, h2: { rating: 5 } };
    expect(earlierAnswers(fb, 'h1')).toEqual({ rating: 2, issues: ['echo'], comment: 'bad line' });
    expect(earlierAnswers(fb, 'h3')).toBeNull();
    expect(earlierAnswers(undefined, 'h1')).toBeNull();
    expect(earlierAnswers({ h1: { rating: 9 } }, 'h1')).toBeNull();
  });

  it('CFB-05 keeps issues only for a low rating, trims the comment, carries the version', () => {
    expect(feedbackEntry({ rating: 3, issues: ['echo', 'echo'], comment: '  hi ' }, '1.0.145'))
      .toEqual({ rating: 3, issues: ['echo'], comment: 'hi', version: '1.0.145' });
    expect(feedbackEntry({ rating: 4, issues: ['echo'], comment: '' }, 'dev'))
      .toEqual({ rating: 4, issues: [], comment: '', version: 'dev' });
  });

  it('CFB-06 lists every host\'s answer for the recordings screen, oldest first, issues as labels', () => {
    const ts = (ms: number) => ({ toDate: () => new Date(ms) });
    const rows = feedbackRows({
      late: { rating: 2, issues: ['echo', 'bogus'], comment: 'bad line', version: '1.0.9', at: ts(T0 + 5) },
      early: { rating: 5, at: ts(T0) },
      junk: { rating: 0 },
    });
    expect(rows.map(r => r.hostId)).toEqual(['early', 'late']);
    expect(rows[1]).toEqual({ hostId: 'late', rating: 2, issues: ['Echo'], comment: 'bad line', version: '1.0.9', at: new Date(T0 + 5) });
    expect(rows[0].at).toEqual(new Date(T0));
    expect(feedbackRows(undefined)).toEqual([]);
  });
});
