import {
  AttendancePerson, SUGGEST_MIN, attendancePeople, attendanceToSave, firestoreSizeEstimate, matchCounts, matchRows,
  nameCandidates, nameSimilarity, normEmail, normName, readSavedAttendance, readZoomAttendance, sheetExtension, sheetRows, sheetStoragePath, zoomCallKey,
} from './zoom-attendance';

/**
 * Zoom attendance (plan: specs/plans/2026-12-15-zoom-attendance-upload.md) — reading the sheet, matching rows to the
 * enrolled people, and what gets saved. The rules: email = 100%; an exact name that only ONE enrolled person has = 100%
 * (operator 2026-12-15); everything else 0–99 and saved only when picked.
 */
describe('Zoom attendance — sheet rows, matching and what is saved', () => {
  const person = (profileid: string, name: string, email: string, extra: Partial<AttendancePerson> = {}): AttendancePerson =>
    ({ profileid, name, email, names: [name].filter(Boolean), emails: [email].filter(Boolean), ...extra });

  const people = (): AttendancePerson[] => [
    person('pAnita', 'Anita Rao', 'anita.rao@example.com'),
    person('pKarthikS', 'Karthik S', 'karthik@example.com'),
    person('pKarthikeyan', 'Karthikeyan Mohan', 'kmohan@example.com'),
    person('pMeena', 'Meena Krishnan', 'meena.k@example.com'),
    person('pPriya1', 'Priya Nair', 'priya.one@example.com'),
    person('pPriya2', 'Priya Nair', 'priya.two@example.com'),
    // moved to existing: a second email from new_user_data
    person('pRahul', 'Rahul Verma', 'rahul@work.example.com', { emails: ['rahul@work.example.com', 'rahul.v@gmail.com'] }),
  ];

  describe('normalising', () => {
    it('emails ignore case, spaces and mailto:', () => {
      expect(normEmail('  Anita.Rao@Example.COM ')).toBe('anita.rao@example.com');
      expect(normEmail('mailto:a b@x.io')).toBe('ab@x.io');
      expect(normEmail(null)).toBe('');
    });
    it('an email cell pasted from a mail client gives just the address', () => {
      expect(normEmail('Anita Rao <Anita.Rao@Example.com>')).toBe('anita.rao@example.com');
      expect(normEmail('anita@x.co;')).toBe('anita@x.co');
      expect(normEmail('anita@x.co, ')).toBe('anita@x.co');
      expect(normEmail('-')).toBe('-');
    });
    it('vowel signs of other scripts stay in their word: different names stay different', () => {
      expect(normName('ராம்')).not.toBe(normName('மீரா'));          // Ram, Meera (Tamil)
      expect(normName('கார்த்திக்')).not.toBe(normName('கிருத்திகா')); // Karthik, Kiruthika
      expect(normName('राम')).not.toBe(normName('मीरा'));             // Ram, Meera (Devanagari)
      expect(normName('மீரா')).toBe(normName(' மீரா '));
    });
    it('name candidates: the name without "(…)", and the bracketed original name', () => {
      expect(nameCandidates("Mom's iPad (Meena Krishnan)")).toEqual(['ipad mom s', 'krishnan meena']);
      expect(nameCandidates('(Meena Krishnan)')).toEqual(['krishnan meena']);
      expect(nameCandidates('Anita Rao')).toEqual(['anita rao']);
      expect(nameCandidates('')).toEqual([]);
    });
    it('names ignore case, accents, punctuation, "(…)" and word order', () => {
      expect(normName('Rao, Anita (iPhone)')).toBe('anita rao');
      expect(normName('  ANITA   rao ')).toBe('anita rao');
      expect(normName('José Núñez')).toBe('jose nunez');
      expect(normName('')).toBe('');
    });
    it('name similarity: 1 for the same name, high for close, low for different', () => {
      expect(nameSimilarity('Anita Rao', 'rao anita')).toBe(1);
      expect(nameSimilarity('Anitha R', 'Anita Rao')).toBeGreaterThan(SUGGEST_MIN / 100);
      expect(nameSimilarity('Karthik', 'Karthik S')).toBeGreaterThan(0.7);
      expect(nameSimilarity('Meena Krishnan', 'Rahul Verma')).toBeLessThan(SUGGEST_MIN / 100);
      expect(nameSimilarity('', 'Anita')).toBe(0);
    });
  });

  describe('sheetRows — columns A and B', () => {
    it('skips the header row, blank rows and repeats; keeps sheet row numbers', () => {
      const rows = sheetRows([
        ['Name', 'Email'],
        ['Anita Rao', 'anita.rao@example.com'],
        ['', ''],
        ['anita rao', 'ANITA.RAO@example.com'],   // same email AND name again (a rejoin) → dropped
        ['Karthik', ''],
        ['karthik', ''],                          // same name, no email (a rejoin) → dropped
        ['', 'only.email@example.com'],
        ['Ravi Rao', 'anita.rao@example.com'],    // same email, another name (one account, two people) → kept
      ]);
      expect(rows).toEqual([
        { row: 2, name: 'Anita Rao', email: 'anita.rao@example.com' },
        { row: 5, name: 'Karthik', email: '' },
        { row: 7, name: '', email: 'only.email@example.com' },
        { row: 8, name: 'Ravi Rao', email: 'anita.rao@example.com' },
      ]);
    });
    it('a "-" or "N/A" email is no email: rows are kept by their names, and a placeholder alone is skipped', () => {
      const rows = sheetRows([['Anita Rao', '-'], ['Meena Krishnan', '-'], ['Ravi Nair', 'N/A'], ['Priya Nair', 'n/a'], ['', '-']]);
      expect(rows.map(r => r.name)).toEqual(['Anita Rao', 'Meena Krishnan', 'Ravi Nair', 'Priya Nair']);
    });
    it("Zoom's own export header is recognised", () => {
      expect(sheetRows([['Name (Original Name)', 'User Email'], ['A B', 'a@b.co']]).map(r => r.row)).toEqual([2]);
      expect(sheetRows([['Participant Name', 'Email-ID'], ['A B', 'a@b.co']]).map(r => r.row)).toEqual([2]);
    });
    it('a sheet with no header keeps its first row; "Email address" / "Full name" headers are recognised', () => {
      expect(sheetRows([['Anita Rao', 'anita.rao@example.com']]).length).toBe(1);
      expect(sheetRows([['Full name', 'Email address'], ['A B', 'a@b.co']]).map(r => r.row)).toEqual([2]);
      expect(sheetRows([[], ['', ''], ['Name', 'E-mail'], ['A B', 'a@b.co']]).map(r => r.row)).toEqual([4]);
    });
    it('only the FIRST filled row can be a header', () => {
      expect(sheetRows([['A B', 'a@b.co'], ['Name', 'Email']]).map(r => r.name)).toEqual(['A B', 'Name']);
    });
    it('null / empty input → no rows', () => {
      expect(sheetRows(null)).toEqual([]);
      expect(sheetRows([])).toEqual([]);
    });
  });

  describe('matchRows', () => {
    it('an enrolled email is 100%, whatever the name says', () => {
      const [m] = matchRows([{ row: 2, name: 'Someone Else', email: 'Meena.K@example.com ' }], people());
      expect(m.score).toBe(100);
      expect(m.via).toBe('email');
      expect(m.person?.profileid).toBe('pMeena');
      expect(m.suggestions).toEqual([]);
    });
    it('a second known email (new_user_data) also matches', () => {
      const [m] = matchRows([{ row: 2, name: '', email: 'rahul.v@gmail.com' }], people());
      expect(m.person?.profileid).toBe('pRahul');
      expect(m.score).toBe(100);
    });
    it('an exact name ONE enrolled person has is 100% — even with an unknown email', () => {
      const [m] = matchRows([{ row: 3, name: 'krishnan, meena', email: 'meena.personal@gmail.com' }], people());
      expect(m.score).toBe(100);
      expect(m.via).toBe('name');
      expect(m.person?.profileid).toBe('pMeena');
    });
    it('an exact name TWO enrolled people have is 99 with both suggested, and nothing chosen', () => {
      const [m] = matchRows([{ row: 4, name: 'Priya Nair', email: '' }], people());
      expect(m.score).toBe(99);
      expect(m.person).toBeNull();
      expect(m.suggestions.map(s => s.person.profileid).sort()).toEqual(['pPriya1', 'pPriya2']);
      expect(m.suggestions.every(s => s.score === 99)).toBeTrue();
    });
    it('a close name is below 100 with the right person first', () => {
      const [m] = matchRows([{ row: 5, name: 'Anitha R', email: 'anitha.r@gmail.com' }], people());
      expect(m.score).toBeLessThan(100);
      expect(m.score).toBeGreaterThanOrEqual(SUGGEST_MIN);
      expect(m.suggestions[0].person.profileid).toBe('pAnita');
      expect(m.person).toBeNull();
    });
    it('suggestions: at most 3, highest first, none below the minimum', () => {
      const [m] = matchRows([{ row: 6, name: 'Karthik', email: '' }], people());
      expect(m.suggestions.length).toBeLessThanOrEqual(3);
      expect(m.suggestions[0].person.profileid).toBe('pKarthikS');
      const scores = m.suggestions.map(s => s.score);
      expect([...scores].sort((a, b) => b - a)).toEqual(scores);
      expect(scores.every(s => s >= SUGGEST_MIN && s < 100)).toBeTrue();
    });
    it('no one alike → 0%, "none", no suggestions', () => {
      const [m] = matchRows([{ row: 7, name: 'iPhone (2)', email: '' }], people());
      expect(m.score).toBe(0);
      expect(m.via).toBe('none');
      expect(m.suggestions).toEqual([]);
    });
    it('a person who is not enrolled is never matched (only the enrolled list is searched)', () => {
      const [m] = matchRows([{ row: 8, name: 'Zed Outsider', email: 'zed@example.com' }], people());
      expect(m.person).toBeNull();
      expect(m.suggestions.map(s => s.person.profileid)).not.toContain('zed');
    });
    it('an email two enrolled people share is not 100%', () => {
      const shared = [person('a', 'Alpha One', 'same@x.io'), person('b', 'Beta Two', 'same@x.io')];
      const [m] = matchRows([{ row: 2, name: '', email: 'same@x.io' }], shared);
      expect(m.score).toBe(99);
      expect(m.suggestions.map(s => s.person.profileid).sort()).toEqual(['a', 'b']);
    });
    it('an email of one person with the exact name of ANOTHER is 99, both suggested, flagged — the admin decides', () => {
      const [m] = matchRows([{ row: 2, name: 'Meena Krishnan', email: 'anita.rao@example.com' }], people());
      expect(m.score).toBe(99);
      expect(m.person).toBeNull();
      expect(m.conflict).toBeTrue();
      expect(m.suggestions.map(s => s.person.profileid).sort()).toEqual(['pAnita', 'pMeena']);
    });
    it('an email several people share, with the exact name only one of them has, is 100% that one', () => {
      const family = [person('f1', 'Priya Nair', 'fam@x.co'), person('f2', 'Ravi Nair', 'fam@x.co')];
      const [m] = matchRows([{ row: 2, name: 'Ravi Nair', email: 'fam@x.co' }], family);
      expect(m.score).toBe(100);
      expect(m.via).toBe('name');
      expect(m.person?.profileid).toBe('f2');
    });
    it("Zoom's \"Display (Original Name)\": the bracketed name counts", () => {
      const [m] = matchRows([{ row: 2, name: "Mom's iPad (Meena Krishnan)", email: '' }], people());
      expect(m.score).toBe(100);
      expect(m.person?.profileid).toBe('pMeena');
    });
    it('Tamil names that share letters are not an exact match', () => {
      const ram = [person('pRam', 'ராம்', 'ram@x.co'), person('pOther', 'Someone', 'o@x.co')];
      const [m] = matchRows([{ row: 2, name: 'மீரா', email: 'meera@gmail.com' }], ram);
      expect(m.score).toBeLessThan(100);
      expect(m.person).toBeNull();
    });
    it('counts: 100% / need a pick / no match', () => {
      const ms = matchRows([
        { row: 2, name: '', email: 'anita.rao@example.com' },
        { row: 3, name: 'Anitha R', email: '' },
        { row: 4, name: 'iPhone (2)', email: '' },
      ], people());
      expect(matchCounts(ms)).toEqual({ total: 3, full: 1, partial: 1, none: 1 });
    });
  });

  describe('attendanceToSave', () => {
    it('100% rows + picked rows, each person once; unpicked, "not here" and not-enrolled picks are skipped', () => {
      const ps = people();
      const ms = matchRows([
        { row: 2, name: '', email: 'anita.rao@example.com' },      // 0: 100% Anita
        { row: 3, name: 'Anitha R', email: '' },                   // 1: picked Anita again → once
        { row: 4, name: 'Karthik', email: '' },                    // 2: picked Karthik S
        { row: 5, name: 'Priya Nair', email: '' },                 // 3: not picked
        { row: 6, name: 'iPhone (2)', email: '' },                 // 4: "not in this workshop"
        { row: 7, name: 'Someone', email: '' },                    // 5: a pick that is not enrolled
      ], ps);
      const picks = new Map<number, string>([[1, 'pAnita'], [2, 'pKarthikS'], [3, ''], [4, '-'], [5, 'notEnrolled']]);
      expect(attendanceToSave(ms, picks, ps)).toEqual(['pAnita', 'pKarthikS']);
    });
    it('a pick on a 100% row does not replace its person', () => {
      const ps = people();
      const ms = matchRows([{ row: 2, name: '', email: 'meena.k@example.com' }], ps);
      expect(attendanceToSave(ms, new Map([[0, 'pAnita']]), ps)).toEqual(['pMeena']);
    });
  });

  describe('attendancePeople', () => {
    it('one per enrolled id, names and emails from both sources, shown name from the dashboard map', () => {
      const shown = { p1: { name: 'Anita Rao', email: 'anita@work.com' }, p2: { name: 'New Person', email: 'new@x.io' } };
      const newUsers = { p1: { name: 'anita rao', email: 'anita@gmail.com', movedtoexist: true }, p2: { name: 'New Person', email: 'new@x.io' } };
      const out = attendancePeople(['p1', 'p2', 'p1', '', 'p3'], shown, newUsers);
      expect(out.map(p => p.profileid)).toEqual(['p1', 'p2', 'p3']);
      expect(out[0].name).toBe('Anita Rao');
      expect(out[0].names).toEqual(['Anita Rao']);               // same name twice → once
      expect(out[0].emails).toEqual(['anita@work.com', 'anita@gmail.com']);
      expect(out[2]).toEqual({ profileid: 'p3', name: '', email: '', names: [], emails: [] });
    });
  });

  describe('files, keys and the saved doc', () => {
    it('accepts .xlsx, .xls and .csv only', () => {
      expect(sheetExtension('Week1.XLSX')).toBe('.xlsx');
      expect(sheetExtension('a.csv')).toBe('.csv');
      expect(sheetExtension('a.xls')).toBe('.xls');
      expect(sheetExtension('a.pdf')).toBe('');
    });
    it('storage path: one folder per workshop and call, time first, unsafe characters replaced', () => {
      expect(sheetStoragePath('W1', 'ch/1', 'week 1 (final).xlsx', 1700000000000))
        .toBe('workshop/zoomattendance/W1/ch_1/1700000000000_week_1_final_.xlsx');
    });
    it('zoom call key: a zoom call\'s challengeid, else null', () => {
      expect(zoomCallKey({ type: 'zoomcall', challengeid: ' z1 ' })).toBe('z1');
      expect(zoomCallKey({ type: 'zoomcall' })).toBeNull();
      expect(zoomCallKey({ type: 'challenge', challengeid: 'c1' })).toBeNull();
      expect(zoomCallKey(undefined)).toBeNull();
    });
    it('size estimate: strings, numbers, maps and lists; never throws on references', () => {
      expect(firestoreSizeEstimate('abc')).toBe(4);
      expect(firestoreSizeEstimate({ ab: 1 })).toBe(3 + 8);
      expect(firestoreSizeEstimate(['a', 'b'])).toBe(4);
      const circular: any = { path: 'x/y', isEqual: () => true }; circular.self = circular;
      expect(firestoreSizeEstimate({ r: circular })).toBe(2 + 3 + 16);
      expect(firestoreSizeEstimate({ ids: new Array(1000).fill('x'.repeat(28)) })).toBeGreaterThan(29000);
    });
    it('reads saved attendance defensively', () => {
      const at = new Date(2026, 11, 12, 18, 40);
      const read = readZoomAttendance({
        dashboardaccess: { x: ['qanda'] },
        zoomattendance: {
          z1: { profileids: ['a', 'b', 'a', ''], zoomsheet: 'https://x', sheetpath: 'p', filename: 'f.xlsx', rows: 3, uploadedat: { toDate: () => at }, uploadedby: 'adm' },
          z2: { zoomsheet: 'no profileids' },
          z3: 'nonsense',
        },
      });
      expect(Object.keys(read)).toEqual(['z1']);
      expect(read['z1']).toEqual({ profileids: ['a', 'b'], zoomsheet: 'https://x', sheetpath: 'p', filename: 'f.xlsx', rows: 3, uploadedat: at, uploadedby: 'adm' });
      expect(readZoomAttendance(null)).toEqual({});
      expect(readSavedAttendance({ profileids: [] })?.profileids).toEqual([]);
    });
  });
});
