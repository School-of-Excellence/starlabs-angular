import { LIGHT_PAGE_SIZE, pageQuery, parsePage, runQueryUrl } from './participant-directory-light';

describe('Participant directory — light read', () => {
  it('posts to Firestore, or to the emulator in emulator builds', () => {
    expect(runQueryUrl('fir-sample-aae4a'))
      .toBe('https://firestore.googleapis.com/v1/projects/fir-sample-aae4a/databases/(default)/documents:runQuery');
    expect(runQueryUrl('demo-x', { host: 'localhost', port: 8080 }))
      .toBe('http://localhost:8080/v1/projects/demo-x/databases/(default)/documents:runQuery');
  });

  it('asks for name and email only, a page at a time, in document order', () => {
    const first = pageQuery(null).structuredQuery;
    expect(first.from).toEqual([{ collectionId: 'participant metadata' }]);
    expect(first.select.fields.map((f: any) => f.fieldPath)).toEqual(['name', 'email']);
    expect(first.orderBy).toEqual([{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }]);
    expect(first.limit).toBe(LIGHT_PAGE_SIZE);
    expect(first.startAt).toBeUndefined();
    const next = pageQuery('projects/p/databases/(default)/documents/participant metadata/abc', 10).structuredQuery;
    expect(next.limit).toBe(10);
    expect(next.startAt).toEqual({ values: [{ referenceValue: 'projects/p/databases/(default)/documents/participant metadata/abc' }], before: false });
  });

  it('reads id, name and email from each document; skips rows without one', () => {
    const base = 'projects/p/databases/(default)/documents/participant metadata/';
    const r = parsePage([
      { document: { name: base + 'p1', fields: { name: { stringValue: ' Ravi ' }, email: { stringValue: 'r@m.test' } } }, readTime: 't' },
      { document: { name: base + 'p2', fields: { name: { integerValue: '42' } } } },
      { document: { name: base + 'p3' } },
      { readTime: 't' },                                   // a progress row, no document
    ]);
    expect(r.people).toEqual([
      { id: 'p1', name: 'Ravi', email: 'r@m.test' },
      { id: 'p2', name: '42', email: '' },
      { id: 'p3', name: '', email: '' },
    ]);
    expect(r.count).toBe(3);
    expect(r.lastName).toBe(base + 'p3');
    expect(parsePage(null)).toEqual({ people: [], lastName: null, count: 0 });
  });

  it('throws on an error row, so the caller falls back to the SDK read', () => {
    expect(() => parsePage([{ error: { message: 'PERMISSION_DENIED' } }])).toThrowError(/PERMISSION_DENIED/);
  });
});
