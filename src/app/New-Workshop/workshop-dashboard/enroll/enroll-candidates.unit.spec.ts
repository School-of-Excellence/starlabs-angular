import {
  EnrollCandidate, buildEnrollCandidates, candidateInitials, chunk, matchesEnrollSearch, mergeCandidates, searchCandidates,
  sortCandidates, withoutEnrolled,
} from './enroll-candidates';

describe('Enroll dialog candidates', () => {
  const dir = [
    { id: 'p1', name: 'Ravi Kumar', email: 'ravi@mail.test' },
    { id: 'p2', name: 'asha', email: 'asha@mail.test' },
    { id: 'p3', name: '', email: 'noname@mail.test' },
    { id: 'p4', name: '', email: '' },                       // nothing to pick by
    { id: 'p1', name: 'Duplicate', email: 'dup@mail.test' }, // same id twice: the first wins
    { id: 'both', name: 'Old Name', email: 'old@mail.test' },
  ];
  const newUsers = {
    n1: { name: 'Zara New', email: 'zara@mail.test' },
    both: { name: 'Fresh Name', email: 'fresh@mail.test' },   // still new: new_user_data details first
  };

  it('merges the directory and the still-new users, tags new users, drops the enrolled and the unnamed', () => {
    const out = buildEnrollCandidates(dir, newUsers, new Set(['p2']));
    expect(out.map(c => c.id)).toEqual(['both', 'p1', 'n1', 'p3']);
    expect(out.find(c => c.id === 'both')).toEqual({ id: 'both', name: 'Fresh Name', email: 'fresh@mail.test', isNew: true });
    expect(out.find(c => c.id === 'n1')!.isNew).toBeTrue();
    expect(out.find(c => c.id === 'p1')).toEqual({ id: 'p1', name: 'Ravi Kumar', email: 'ravi@mail.test', isNew: false });
  });

  it('merges once; the enrolled filter is applied separately and keeps the order', () => {
    const merged = mergeCandidates(dir, newUsers);
    expect(merged.map(c => c.id)).toEqual(['p2', 'both', 'p1', 'n1', 'p3']);
    expect(withoutEnrolled(merged, new Set(['both', 'p3'])).map(c => c.id)).toEqual(['p2', 'p1', 'n1']);
    expect(withoutEnrolled(merged, new Set(['p2'])).map(c => c.id))
      .toEqual(buildEnrollCandidates(dir, newUsers, new Set(['p2'])).map(c => c.id));
  });

  it('sorts a few thousand people quickly (one shared collator)', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ id: `p${i}`, name: `Person ${(i * 7919) % 5000}`, email: '' }));
    const t0 = performance.now();
    const out = mergeCandidates(many, null);
    expect(out.length).toBe(5000);
    expect(out[0].name).toBe('Person 0');
    expect(out[1].name).toBe('Person 1');            // numeric order, not "Person 1" < "Person 10" < "Person 100"
    expect(performance.now() - t0).toBeLessThan(400);
  });

  it('works with either source missing', () => {
    expect(buildEnrollCandidates(null, newUsers, new Set()).map(c => c.id)).toEqual(['both', 'n1']);
    expect(buildEnrollCandidates(dir, null, new Set()).every(c => !c.isNew)).toBeTrue();
  });

  it('sorts by name, people without a name last', () => {
    const list: EnrollCandidate[] = [
      { id: 'a', name: '', email: 'a@x.test', isNew: false },
      { id: 'b', name: 'bala', email: '', isNew: false },
      { id: 'c', name: 'Arun', email: '', isNew: false },
    ];
    expect(sortCandidates(list).map(c => c.id)).toEqual(['c', 'b', 'a']);
  });

  it('searches name and email, every word, any case', () => {
    const c: EnrollCandidate = { id: 'p1', name: 'Ravi Kumar', email: 'ravi.k@mail.test', isNew: false };
    expect(matchesEnrollSearch(c, 'KUMAR')).toBeTrue();
    expect(matchesEnrollSearch(c, 'ravi.k@')).toBeTrue();
    expect(matchesEnrollSearch(c, 'ravi mail.test')).toBeTrue();
    expect(matchesEnrollSearch(c, 'ravi nobody')).toBeFalse();
    expect(matchesEnrollSearch(c, '   ')).toBeTrue();
  });

  it('pages the matches and filters by who', () => {
    const out = buildEnrollCandidates(dir, newUsers, new Set());
    const r = searchCandidates(out, '', 'all', 2);
    expect(r.total).toBe(5);
    expect(r.shown.length).toBe(2);
    expect(searchCandidates(out, '', 'new', 10).shown.map(c => c.id)).toEqual(['both', 'n1']);
    expect(searchCandidates(out, '', 'existing', 10).shown.map(c => c.id)).toEqual(['p2', 'p1', 'p3']);
    expect(searchCandidates(out, 'mail.test', 'new', 10).total).toBe(2);
  });

  it('initials and chunks', () => {
    expect(candidateInitials({ id: 'x', name: 'ravi kumar s', email: '', isNew: false })).toBe('RS');
    expect(candidateInitials({ id: 'x', name: '', email: 'a@b.test', isNew: false })).toBe('A');
    expect(candidateInitials({ id: 'x', name: '', email: '', isNew: false })).toBe('?');
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 30)).toEqual([]);
  });
});
