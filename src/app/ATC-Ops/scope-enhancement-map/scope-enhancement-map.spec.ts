/**
 * Unit spec for the PURE scope-enhancement-map module (no Angular, no Firestore).
 * Synthetic data only — no real ATC data (CLAUDE.md: ATC data is off-limits outside the emulator).
 */
import {
  docToRow, episodeMetadata, EpisodeRow, ExportEpisode, ExportMeta, filterRows, EMPTY_FILTER, isoDay, lastRxDay,
  parseExport, readSource, renderFormQA, sourceFromMeta, sourceSummaries, specialistOptions, tileCounts,
  transcriptFields, untaggedCount, validateTranscript, MIN_TRANSCRIPT_CHARS,
} from './scope-enhancement-map';

const PRE = 'pSvB62jcyrgSSUI1WqtC';
const BIG = 'QundpMXgXlXiCJYZ7WU4';

function meta(over: Partial<ExportMeta> = {}): ExportMeta {
  return {
    kind: 'scope-enhancement-episodes', version: 1, builtAt: '2026-11-30T09:54:41.431Z', rxBefore: '2026-02-01',
    products: ['uP!', 'LYL'], anyAuthor: false, groupDate: 'latest_before_rx',
    episodeGapDays: 60, matchWindowDays: 60, counts: {}, ...over,
  };
}

function ep(id: string, over: Partial<ExportEpisode> = {}): ExportEpisode {
  return {
    anchorAtcId: id, atcIds: [id], profileid: 'p-' + id, participantName: 'Test ' + id,
    class: 'second_cycle', skipReason: null, product: 'uP!',
    rxStart: '2025-04-27T21:11:00.000Z', rxEnd: '2025-04-27T21:11:00.000Z',
    authorIds: ['a1'], authorNames: ['alice author'],
    formGroup: { queueId: 'q1', queueName: 'Queue 1', date: '2025-03-28T13:22:24.181Z', gapDays: 30,
      formIds: [BIG, PRE], formNames: ['B!G', 'Pre-ATC'], formDocIds: ['f1', 'f2', 'f3'] },
    ...over,
  };
}

const file = (m: any, episodes: any[]) => JSON.stringify({ meta: m, episodes, skipped: [] });

/** Export episode → stored doc (as Firestore would return it) → row. */
function rowOf(e: ExportEpisode, m: ExportMeta = meta(), extra: Record<string, unknown> = {}): EpisodeRow {
  return docToRow(e.anchorAtcId, { ...episodeMetadata(e, sourceFromMeta(m), null), ...extra })!;
}

describe('scope-enhancement-map (pure)', () => {

  describe('source / set', () => {
    it('core export → set core, required authors', () => {
      const s = sourceFromMeta(meta());
      expect(s.set).toBe('core');
      expect(s.anyauthor).toBeFalse();
      expect(s.groupdate).toBe('latest_before_rx');
    });

    it('LFL export → set lfl, any author', () => {
      const s = sourceFromMeta(meta({ products: ['LFL'], anyAuthor: true }));
      expect(s.set).toBe('lfl');
      expect(s.anyauthor).toBeTrue();
    });

    it('readSource rejects a missing / malformed map', () => {
      expect(readSource(undefined)).toBeNull();
      expect(readSource({ set: 'other', products: [] })).toBeNull();
      expect(readSource({ set: 'lfl' })).toBeNull();
      expect(readSource(sourceFromMeta(meta()))?.set).toBe('core');
    });

    it('lastRxDay: rxBefore is exclusive', () => {
      expect(lastRxDay('2026-02-01')).toBe('2026-01-31');
    });
  });

  describe('parseExport', () => {
    it('accepts a valid file and copies meta into source', () => {
      const p = parseExport(file(meta({ products: ['LFL'], anyAuthor: true }), [ep('A'), ep('B', { class: 'first_cycle' })]));
      expect(p.ok).toBeTrue();
      expect(p.source?.set).toBe('lfl');
      expect(p.counts).toEqual({ first_cycle: 1, second_cycle: 1, standalone_preatc: 0 });
    });

    it('rejects non-JSON and the wrong kind', () => {
      expect(parseExport('{').error).toContain('JSON');
      expect(parseExport(file({ ...meta(), kind: 'x' }, [ep('A')])).ok).toBeFalse();
    });

    it('rejects an older export without products / groupDate', () => {
      const old: any = meta();
      delete old.products; delete old.groupDate;
      const p = parseExport(file(old, [ep('A')]));
      expect(p.ok).toBeFalse();
      expect(p.error).toContain('re-run');
    });

    it('skips malformed episodes and keeps the first of a duplicate anchor', () => {
      const p = parseExport(file(meta(), [
        ep('A'), ep('A', { participantName: 'dup' }),
        ep('B', { class: null }),                              // unclassified
        ep('C', { atcIds: ['X'] }),                            // anchor not in atcIds
        ep('D', { rxStart: 'nope' }),                          // bad date
      ]));
      expect(p.ok).toBeTrue();
      expect(p.episodes.map((e) => e.participantName)).toEqual(['Test A']);
      expect(p.invalid).toBe(3);
    });

    it('a file with no valid episodes is an error', () => {
      expect(parseExport(file(meta(), [ep('B', { class: null })])).ok).toBeFalse();
    });
  });

  describe('episodeMetadata / docToRow', () => {
    it('metadata never contains transcript fields (re-import cannot clobber a transcript)', () => {
      const m = episodeMetadata(ep('A'), sourceFromMeta(meta()), 'NOW');
      ['transcript_text', 'chars', 'transcriptsource', 'savedby', 'savedat', 'updatedby', 'updatedat']
        .forEach((k) => expect(k in m).withContext(k).toBeFalse());
      expect((m['source'] as any).set).toBe('core');
    });

    it('round-trips every display field', () => {
      const r = rowOf(ep('A', { atcIds: ['A', 'B'] }));
      expect(r.key).toBe('A');
      expect(r.set).toBe('core');
      expect(r.atcIds).toEqual(['A', 'B']);
      expect(r.specialistNames).toEqual(['Alice Author']);
      expect(r.queueName).toBe('Queue 1');
      expect(r.formGapDays).toBe(30);
      expect(r.formDocIds).toEqual(['f1', 'f2', 'f3']);
      expect(r.formSummary).toBe('B!G + Pre-ATC');
      expect(r.hasTranscript).toBeFalse();
    });

    it('a doc without source (pre-§12) defaults to core and is counted as untagged', () => {
      const d: any = episodeMetadata(ep('A'), sourceFromMeta(meta()), null);
      delete d.source;
      const r = docToRow('A', d)!;
      expect(r.set).toBe('core');
      expect(r.source).toBeNull();
      expect(untaggedCount([r, rowOf(ep('B'))])).toBe(1);
    });

    it('a doc with no valid class is not a row', () => {
      expect(docToRow('A', { class: 'skipped' })).toBeNull();
    });

    it('specialist name falls back to the id', () => {
      expect(rowOf(ep('A', { authorIds: ['a9'], authorNames: [] })).specialistNames).toEqual(['a9']);
    });
  });

  describe('dates (IST)', () => {
    it('a UTC evening that is already the next day in IST shows the IST day', () => {
      expect(isoDay(Date.parse('2025-04-27T21:11:00.000Z'))).toBe('2025-04-28');
      expect(isoDay(Date.parse('2025-04-27T10:00:00.000Z'))).toBe('2025-04-27');
      expect(isoDay(null)).toBe('');
    });
  });

  describe('filters, tiles, options, rules strip', () => {
    const lfl = meta({ products: ['LFL'], anyAuthor: true, builtAt: '2026-11-30T09:54:29.563Z' });
    const rows = [
      rowOf(ep('A', { class: 'first_cycle' })),
      rowOf(ep('B', { authorIds: ['a1', 'a2'], authorNames: ['alice author', 'bob b'] }), meta(), { transcript_text: 'x'.repeat(250), chars: 250 }),
      rowOf(ep('C', { authorIds: ['z1'], authorNames: ['zed lfl'], product: 'LFL' }), lfl),
    ];

    it('set filter scopes rows; negative control: core rows excluded from lfl', () => {
      expect(filterRows(rows, { ...EMPTY_FILTER, set: 'lfl' }).map((r) => r.key)).toEqual(['C']);
      expect(filterRows(rows, { ...EMPTY_FILTER, set: 'core' }).map((r) => r.key)).toEqual(['A', 'B']);
    });

    it('specialist, class, transcript and search filters', () => {
      expect(filterRows(rows, { ...EMPTY_FILTER, specialist: 'a2' }).map((r) => r.key)).toEqual(['B']);
      expect(filterRows(rows, { ...EMPTY_FILTER, specialist: 'z1' }).map((r) => r.key)).toEqual(['C']);
      expect(filterRows(rows, { ...EMPTY_FILTER, cls: 'first_cycle' }).map((r) => r.key)).toEqual(['A']);
      expect(filterRows(rows, { ...EMPTY_FILTER, transcript: 'yes' }).map((r) => r.key)).toEqual(['B']);
      expect(filterRows(rows, { ...EMPTY_FILTER, transcript: 'no' }).length).toBe(2);
      expect(filterRows(rows, { ...EMPTY_FILTER, search: 'p-c' }).map((r) => r.key)).toEqual(['C']);
    });

    it('tiles count classes and transcripts', () => {
      expect(tileCounts(rows)).toEqual({
        episodes: 3, first_cycle: 1, second_cycle: 2, standalone_preatc: 0, withTranscript: 1, withoutTranscript: 2,
      });
    });

    it('specialist options come from both sets (LFL authors included)', () => {
      expect(specialistOptions(rows).map((o) => o.id)).toEqual(['a1', 'a2', 'z1']);
    });

    it('one rules-strip line per set, in Core, LFL order', () => {
      const s = sourceSummaries([rows[2], rows[0], rows[1]]);
      expect(s.map((x) => [x.set, x.count, x.source.anyauthor])).toEqual([['core', 2, false], ['lfl', 1, true]]);
      expect(s.every((x) => !x.mixedBuilds)).toBeTrue();
    });

    it('flags mixed builds and keeps the newest', () => {
      const older = rowOf(ep('D'), meta({ builtAt: '2026-11-01T00:00:00.000Z' }));
      const core = sourceSummaries([older, rows[0]])[0];
      expect(core.mixedBuilds).toBeTrue();
      expect(core.source.builtat).toBe('2026-11-30T09:54:41.431Z');
    });
  });

  describe('transcript', () => {
    it('validates length', () => {
      expect(validateTranscript('').ok).toBeFalse();
      expect(validateTranscript('x'.repeat(MIN_TRANSCRIPT_CHARS - 1)).ok).toBeFalse();
      expect(validateTranscript('x'.repeat(MIN_TRANSCRIPT_CHARS)).ok).toBeTrue();
    });

    it('first save sets savedby; replace keeps it; never writes `source`', () => {
      const actor = { uid: 'u', pid: 'p', name: 'n' };
      const first = transcriptFields('  hello  ', actor, 'T', true);
      expect(first['transcript_text']).toBe('hello');
      expect(first['transcriptsource']).toBe('paste');
      expect('source' in first).toBeFalse();
      expect(first['savedby']).toEqual(actor);
      expect('savedby' in transcriptFields('x', actor, 'T', false)).toBeFalse();
    });
  });

  describe('renderFormQA', () => {
    it('drops label/video/audio/empty, formats dates and arrays', () => {
      const qa = renderFormQA([
        { type: 'label', fieldname: 'L', value: 'x' },
        { type: 'text', fieldname: 'Empty', value: '' },
        { type: 'date', fieldname: 'When', value: '2025-03-28T13:22:24.181Z' },
        { type: 'checkbox', fieldname: 'Pick', value: ['a', 'b'] },
        { type: 'text', fieldname: ' Goal ', value: 'grow' },
      ]);
      expect(qa).toEqual([
        { q: 'When', a: '2025-03-28' },
        { q: 'Pick', a: '-a\n-b' },
        { q: 'Goal', a: 'grow' },
      ]);
    });
  });
});
