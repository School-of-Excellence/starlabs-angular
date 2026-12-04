/**
 * Unit spec for the PURE scope-enhancement-map module (no Angular, no Firestore).
 * Synthetic data only — no real ATC data (CLAUDE.md: ATC data is off-limits outside the emulator).
 */
import {
  docToRow, episodeMetadata, EpisodeRow, ExportEpisode, ExportMeta, filterRows, EMPTY_FILTER, isoDay, lastRxDay,
  parseExport, readSource, renderFormQA, sourceFromMeta, sourceSummaries, specialistOptions, tileCounts,
  transcriptFields, untaggedCount, validateTranscript, MIN_TRANSCRIPT_CHARS, checkVideoLink,
  safeErrorMessage, UNKNOWN_SPECIALIST, unresolvedAuthorIds, productOptions, SET_LABEL,
  transcriptRemovalFields, TRANSCRIPT_FIELDS,
  checkEntry,
  toParticipantVideo, groupVideosByProfile, videoEventIds,
  videoLinksFields, videoStatus, planVideoSync, readVideoSource, readVideoLinks, toSavedLink, matchKey, SavedVideoLink,
  eventFitsQueue, eventAfterQueueEnd, eventsInRange, readQueueEventMap, prefillQueueEventMap, existingLinkKeys,
  matchSeVideos, QueueWindow, SeEvent, ParticipantVideo, EVENT_MARGIN_DAYS,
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
      ['transcript_text', 'chars', 'transcriptsource', 'savedby', 'savedat', 'updatedby', 'updatedat',
       'video_url', 'video_url_shared', 'video_filename', 'video_source', 'video_pvid', 'video_linkok']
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

    it('a missing specialist name never falls back to the id', () => {
      expect(rowOf(ep('A', { authorIds: ['a9'], authorNames: [] })).specialistNames).toEqual([UNKNOWN_SPECIALIST]);
    });

    it('a stored name equal to the id (LFL export fallback) is treated as missing', () => {
      const e = ep('A', { authorIds: ['Zx9Zx9Zx9Zx9Zx9Zx9Zx'], authorNames: ['Zx9Zx9Zx9Zx9Zx9Zx9Zx'] });
      expect(rowOf(e).specialistNames).toEqual([UNKNOWN_SPECIALIST]);
    });

    it('unresolvedAuthorIds lists ONLY authors without a real stored name, de-duplicated', () => {
      const docs = [
        { authorids: ['a1', 'z1'], authornames: ['alice', 'z1'] },
        { authorids: ['z1', 'z2'], authornames: ['z1', ''] },
        { authorids: ['a2'], authornames: ['bob'] },
      ];
      expect(unresolvedAuthorIds(docs)).toEqual(['z1', 'z2']);
      expect(unresolvedAuthorIds([{}])).toEqual([]);
    });

    it('profile_data names fill only the missing ones; stored names win', () => {
      const resolved = new Map([['z1', 'zed from profile'], ['a1', 'should not be used']]);
      const d: any = episodeMetadata(ep('A', { authorIds: ['a1', 'z1', 'z9'], authorNames: ['alice author', 'z1', 'z9'] }),
        sourceFromMeta(meta()), null);
      expect(docToRow('A', d, resolved)!.specialistNames).toEqual(['Alice Author', 'Zed From Profile', UNKNOWN_SPECIALIST]);
    });

    it('UI labels never say "core"', () => {
      expect(Object.values(SET_LABEL).some((l) => /core/i.test(l))).toBeFalse();
    });

    it('a missing queue name never falls back to the queue id', () => {
      const e = ep('A'); e.formGroup = { ...e.formGroup!, queueName: undefined as any };
      expect(rowOf(e).queueName).toBe('');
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
      expect(filterRows(rows, { ...EMPTY_FILTER, product: 'LFL' }).map((r) => r.key)).toEqual(['C']);
      expect(filterRows(rows, { ...EMPTY_FILTER, product: 'uP!' }).map((r) => r.key)).toEqual(['A', 'B']);
      expect(productOptions(rows)).toEqual(['LFL', 'uP!']);
    });

    it('specialist, class, transcript and search filters', () => {
      expect(filterRows(rows, { ...EMPTY_FILTER, specialist: 'a2' }).map((r) => r.key)).toEqual(['B']);
      expect(filterRows(rows, { ...EMPTY_FILTER, specialist: 'z1' }).map((r) => r.key)).toEqual(['C']);
      expect(filterRows(rows, { ...EMPTY_FILTER, cls: 'first_cycle' }).map((r) => r.key)).toEqual(['A']);
      expect(filterRows(rows, { ...EMPTY_FILTER, transcript: 'yes' }).map((r) => r.key)).toEqual(['B']);
      expect(filterRows(rows, { ...EMPTY_FILTER, transcript: 'no' }).length).toBe(2);
      expect(filterRows(rows, { ...EMPTY_FILTER, search: 'test c' }).map((r) => r.key)).toEqual(['C']);
      // ids are not searchable (they are never shown)
      expect(filterRows(rows, { ...EMPTY_FILTER, search: 'p-c' }).length).toBe(0);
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

  describe('checkVideoLink (Dropbox file link → direct download)', () => {
    const SCL = 'https://www.dropbox.com/scl/fi/abc123xyz/SE%20session%201.mp4?rlkey=k9k9k9&st=s1&dl=0';

    it('accepts a /scl/fi/ share link and rewrites it to a direct download, keeping rlkey/st', () => {
      const c = checkVideoLink('  ' + SCL + '  ');
      expect(c.ok).toBeTrue();
      expect(c.fileName).toBe('SE session 1.mp4');
      expect(c.sharedUrl).toBe(SCL);
      const d = new URL(c.directUrl!);
      expect(d.hostname).toBe('dl.dropboxusercontent.com');
      expect(d.searchParams.get('dl')).toBe('1');
      expect(d.searchParams.get('rlkey')).toBe('k9k9k9');
      expect(d.searchParams.get('st')).toBe('s1');
    });

    it('accepts legacy /s/ links, dl=1 links, raw=1 links and already-direct links', () => {
      expect(checkVideoLink('https://www.dropbox.com/s/abc/rec.MOV?dl=0').ok).toBeTrue();
      expect(checkVideoLink('https://dropbox.com/s/abc/rec.m4v').ok).toBeTrue();
      const raw = checkVideoLink('https://www.dropbox.com/scl/fi/a/b.webm?rlkey=k&raw=1');
      expect(raw.ok).toBeTrue();
      expect(new URL(raw.directUrl!).searchParams.has('raw')).toBeFalse();
      expect(checkVideoLink('https://dl.dropboxusercontent.com/scl/fi/a/b.mp4?rlkey=k&dl=1').ok).toBeTrue();
    });

    it('rejects folder links', () => {
      expect(checkVideoLink('https://www.dropbox.com/scl/fo/abc/xyz?rlkey=k&dl=0').error).toContain('FOLDER');
      expect(checkVideoLink('https://www.dropbox.com/sh/abc/xyz?dl=0').error).toContain('FOLDER');
    });

    it('rejects a /scl/fi/ link without rlkey', () => {
      expect(checkVideoLink('https://www.dropbox.com/scl/fi/abc/rec.mp4?dl=0').error).toContain('rlkey');
    });

    it('rejects non-video files', () => {
      expect(checkVideoLink('https://www.dropbox.com/scl/fi/abc/notes.pdf?rlkey=k&dl=0').error).toContain('not a video');
      expect(checkVideoLink('https://www.dropbox.com/scl/fi/abc/noext?rlkey=k&dl=0').ok).toBeFalse();
    });

    it('rejects other hosts, http, spaces, garbage and empty', () => {
      expect(checkVideoLink('https://drive.google.com/file/d/abc/view').error).toContain('Not a Dropbox');
      expect(checkVideoLink('https://evil.com/s/abc/rec.mp4').ok).toBeFalse();
      expect(checkVideoLink('https://dropbox.com.evil.com/s/abc/rec.mp4').ok).toBeFalse();
      expect(checkVideoLink('http://www.dropbox.com/s/abc/rec.mp4').error).toContain('https');
      expect(checkVideoLink(SCL + ' ' + SCL).error).toContain('spaces');
      expect(checkVideoLink('C:\\videos\\rec.mp4').ok).toBeFalse();
      expect(checkVideoLink('www.dropbox.com/s/abc/rec.mp4').ok).toBeFalse();
      expect(checkVideoLink('').ok).toBeFalse();
    });

    it('rejects a Dropbox page that is not a share link', () => {
      expect(checkVideoLink('https://www.dropbox.com/home/Scope%20Enhancement/rec.mp4').ok).toBeFalse();
    });

    it('saved fields: link stored when valid, nulls when absent (clears an old link)', () => {
      const actor = { uid: 'u', pid: 'p', name: 'n' };
      const withV = transcriptFields('x', actor, 'T', true, checkVideoLink(SCL));
      expect(withV['video_url_shared']).toBe(SCL);
      expect(String(withV['video_url'])).toContain('dl.dropboxusercontent.com');
      expect(withV['video_filename']).toBe('SE session 1.mp4');
      const none = transcriptFields('x', actor, 'T', false, null);
      expect(none['video_url']).toBeNull();
      expect(none['video_url_shared']).toBeNull();
      const bad = transcriptFields('x', actor, 'T', false, checkVideoLink('https://x.com/a.mp4'));
      expect(bad['video_url']).toBeNull();
    });

    it('row + filter: hasVideo from video_url', () => {
      const withV = rowOf(ep('V'), meta(), { video_url: 'https://dl.dropboxusercontent.com/s/a/b.mp4?dl=1', video_filename: 'b.mp4' });
      const without = rowOf(ep('W'));
      expect(withV.hasVideo).toBeTrue();
      expect(without.hasVideo).toBeFalse();
      // a link saved before video_source existed was pasted → manual
      expect(filterRows([withV, without], { ...EMPTY_FILTER, video: 'manual' }).map((r) => r.key)).toEqual(['V']);
      expect(filterRows([withV, without], { ...EMPTY_FILTER, video: 'auto' }).map((r) => r.key)).toEqual([]);
      expect(filterRows([withV, without], { ...EMPTY_FILTER, video: 'missing' }).map((r) => r.key)).toEqual(['W']);
    });
  });

  describe('checkEntry — transcript and video link are each optional, at least one', () => {
    const LINK = 'https://www.dropbox.com/s/abc/rec.mp4?dl=0';
    const TEXT = 'x'.repeat(MIN_TRANSCRIPT_CHARS);
    it('video link only is enough', () => expect(checkEntry('', LINK).ok).toBeTrue());
    it('transcript only is enough', () => expect(checkEntry(TEXT, '').ok).toBeTrue());
    it('both is fine', () => expect(checkEntry(TEXT, LINK).ok).toBeTrue());
    it('neither is refused', () => expect(checkEntry('  ', ' ').error).toContain('transcript or a video link'));
    it('a filled-in transcript must still be long enough', () => expect(checkEntry('short', LINK).ok).toBeFalse());
    it('a filled-in link must still pass the check', () => {
      expect(checkEntry(TEXT, 'https://www.dropbox.com/scl/fo/a/b?rlkey=k').ok).toBeFalse();
      expect(checkEntry('', 'https://drive.google.com/file/d/a/view').ok).toBeFalse();
    });
    it('video-only save removes the transcript fields and stores the link', () => {
      const DEL = { del: true };
      const f = transcriptFields('', { uid: 'u', pid: 'p', name: 'n' }, 'T', true, checkVideoLink(LINK), DEL);
      expect(f['transcript_text']).toBe(DEL);
      expect(f['chars']).toBe(DEL);
      expect(f['transcriptsource']).toBe(DEL);
      expect(f['video_url_shared']).toBe(LINK);
      expect(f['savedby']).toBeTruthy();
    });
    it('a video-only doc reads as "no transcript, video saved"', () => {
      const d: any = { ...episodeMetadata(ep('A'), sourceFromMeta(meta()), null), video_url: 'https://dl.dropboxusercontent.com/s/a/b.mp4?dl=1' };
      const r = docToRow('A', d)!;
      expect(r.hasTranscript).toBeFalse();
      expect(r.hasVideo).toBeTrue();
    });
  });

  describe('transcriptRemovalFields', () => {
    it('deletes every field a save writes (incl. video) and records who removed it', () => {
      const actor = { uid: 'u', pid: 'p', name: 'n' };
      const DEL = { del: true };
      const saved = transcriptFields('x'.repeat(250), actor, 'T', true, checkVideoLink('https://www.dropbox.com/s/a/b.mp4'));
      const removed = transcriptRemovalFields(actor, 'T2', DEL);
      Object.keys(saved).filter((k) => k !== 'updatedby' && k !== 'updatedat')
        .forEach((k) => expect(removed[k]).withContext(k).toBe(DEL));
      expect(removed['removedby']).toEqual(actor);
      expect(removed['removedat']).toBe('T2');
      // episode metadata is never touched
      ['class', 'atcids', 'source', 'formgroup', 'participantname'].forEach((k) => expect(k in removed).toBeFalse());
      expect(TRANSCRIPT_FIELDS.length).toBe(16);
    });

    it('after removal the row reads as "no transcript, no video"', () => {
      const d: any = { ...episodeMetadata(ep('A'), sourceFromMeta(meta()), null), transcript_text: 'x'.repeat(250), video_url: 'u' };
      TRANSCRIPT_FIELDS.forEach((k) => delete d[k]);
      const r = docToRow('A', d)!;
      expect(r.hasTranscript).toBeFalse();
      expect(r.hasVideo).toBeFalse();
    });
  });

  describe('safeErrorMessage', () => {
    it('redacts Firestore paths and id-like tokens, keeps the code', () => {
      const m = safeErrorMessage({ code: 'permission-denied',
        message: 'No access to projects/p1/databases/firestore-atc/documents/atc_se_transcript/Ab3dEf6hIj9kLm2nOp5q' });
      expect(m).toContain('permission-denied');
      expect(m).not.toContain('Ab3dEf6hIj9kLm2nOp5q');
      expect(m).not.toContain('atc_se_transcript/');
      expect(safeErrorMessage(new Error('doc Ab3dEf6hIj9kLm2nOp5q missing'))).toBe('doc [id] missing');
      expect(safeErrorMessage('plain')).toBe('plain');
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

  describe('participant videos (read-only column)', () => {
    const ts = (iso: string) => ({ toMillis: () => Date.parse(iso) });
    const doc = (over: any = {}) => ({
      profileid: 'p1', title: ' SE call ', type: 'Event', recordeddate: ts('2025-04-01T10:00:00Z'),
      eventref: { id: 'ev1', path: 'event collection/ev1' }, videourl: 'https://x/v.mp4', delete: false, ...over,
    });

    it('maps a doc and drops deleted / profile-less docs', () => {
      expect(toParticipantVideo('v1', doc())).toEqual({
        id: 'v1', profileid: 'p1', title: 'SE call', type: 'Event', recordedDate: Date.parse('2025-04-01T10:00:00Z'),
        eventId: 'ev1', url: 'https://x/v.mp4',
      });
      expect(toParticipantVideo('v2', doc({ delete: true }))).toBeNull();
      expect(toParticipantVideo('v3', doc({ profileid: '  ' }))).toBeNull();
      expect(toParticipantVideo('v4', doc({ profileid: null }))).toBeNull();
    });

    it('keeps missing event / date / url as empty', () => {
      const v = toParticipantVideo('v5', doc({ eventref: null, recordeddate: null, videourl: undefined, type: undefined }))!;
      expect(v.eventId).toBeNull();
      expect(v.recordedDate).toBeNull();
      expect(v.url).toBe('');
      expect(v.type).toBe('');
    });

    it('groups by profile, newest first, undated last', () => {
      const a = toParticipantVideo('a', doc({ recordeddate: ts('2025-01-01T00:00:00Z') }))!;
      const b = toParticipantVideo('b', doc({ recordeddate: ts('2025-06-01T00:00:00Z') }))!;
      const c = toParticipantVideo('c', doc({ recordeddate: null }))!;
      const d = toParticipantVideo('d', doc({ profileid: 'p2' }))!;
      const m = groupVideosByProfile([a, c, b, d]);
      expect(m.get('p1')!.map((v) => v.id)).toEqual(['b', 'a', 'c']);
      expect(m.get('p2')!.map((v) => v.id)).toEqual(['d']);
      expect(m.get('p3')).toBeUndefined();
    });

    it('lists unique event ids', () => {
      const vs = [doc(), doc(), doc({ eventref: { id: 'ev2' } }), doc({ eventref: null })]
        .map((d, i) => toParticipantVideo('v' + i, d)!);
      expect(videoEventIds(vs)).toEqual(['ev1', 'ev2']);
    });
  });

  describe('queue ↔ event map', () => {
    const D = (s: string) => Date.parse(s + 'T06:00:00.000Z');
    const Q = (over: Partial<QueueWindow> = {}): QueueWindow =>
      ({ id: 'q1', name: 'Evolution Prep', start: D('2025-02-05'), end: D('2025-05-10'), liveEventId: null, ...over });
    const E = (id: string, day: string | null, over: Partial<SeEvent> = {}): SeEvent =>
      ({ id, name: 'SE ' + id, start: day ? D(day) : null, mappedQueueIds: [], ...over });
    const V = (id: string, ev: string | null, day: string | null, url = 'https://x/' + id + '.mp4'): ParticipantVideo =>
      ({ id, profileid: 'p1', title: id, type: 'Event', recordedDate: day ? D(day) : null, eventId: ev, url });

    it('margin is 60 days (operator, 2026-12-04)', () => expect(EVENT_MARGIN_DAYS).toBe(60));

    it('fits: queue start … queue end + 60 d, inclusive; before start / undated / no window = out', () => {
      const q = Q();
      expect(eventFitsQueue(E('a', '2025-02-05'), q)).toBeTrue();
      expect(eventFitsQueue(E('b', '2025-07-09'), q)).toBeTrue();    // end + 60 d
      expect(eventFitsQueue(E('c', '2025-07-10'), q)).toBeFalse();   // end + 61 d
      expect(eventFitsQueue(E('d', '2025-02-04'), q)).toBeFalse();
      expect(eventFitsQueue(E('e', null), q)).toBeFalse();
      expect(eventFitsQueue(E('f', '2025-03-01'), Q({ end: null }))).toBeFalse();
    });

    it('flags events after the queue end', () => {
      expect(eventAfterQueueEnd(E('a', '2025-05-11'), Q())).toBeTrue();
      expect(eventAfterQueueEnd(E('b', '2025-05-10'), Q())).toBeFalse();
    });

    it('lists events fitting any queue plus already-ticked ones, newest first', () => {
      const q2 = Q({ id: 'q2', start: D('2025-10-12'), end: D('2026-01-22') });
      const evs = [E('old', '2024-01-01'), E('feb', '2025-03-08'), E('nov', '2025-11-22'), E('far', '2027-01-01')];
      expect(eventsInRange(evs, [Q(), q2], {}).map((e) => e.id)).toEqual(['nov', 'feb']);
      expect(eventsInRange(evs, [Q(), q2], { q1: ['old'] }).map((e) => e.id)).toEqual(['nov', 'feb', 'old']);
    });

    it('reads a stored map defensively', () => {
      expect(readQueueEventMap(undefined)).toBeNull();
      expect(readQueueEventMap({ queues: [] })).toBeNull();
      expect(readQueueEventMap({ queues: { q1: ['a', 'a', '', 7, 'b'], q2: 'x' } })).toEqual({ q1: ['a', 'b'] });
    });

    it('pre-fills from liveeventid and mappedqueue[]; one event can serve several queues', () => {
      const q2 = Q({ id: 'q2', liveEventId: 'live' });
      const evs = [E('shared', '2025-03-01', { mappedQueueIds: ['q1', 'q2'] }), E('other', '2025-03-01', { mappedQueueIds: ['q9'] })];
      expect(prefillQueueEventMap([Q(), q2], evs)).toEqual({ q1: ['shared'], q2: ['live', 'shared'] });
      expect([...existingLinkKeys([Q(), q2], evs)].sort()).toEqual(['q1|shared', 'q2|live', 'q2|shared']);
    });

    it('matches only videos on mapped events; best = most recently recorded (no Rx check), undated last', () => {
      const vs = [V('old', 'e1', '2025-01-01'), V('new', 'e2', '2025-09-20'), V('nodate', 'e1', null), V('unmapped', 'e9', '2026-01-01'), V('noev', null, '2026-01-01')];
      const m = matchSeVideos(vs, ['e1', 'e2']);
      expect(m.count).toBe(3);
      expect(m.best?.id).toBe('new');
      expect(matchSeVideos(vs, undefined)).toEqual({ all: [], best: null, count: 0, noLink: 0 });
      expect(matchSeVideos([V('nodate', 'e1', null)], ['e1']).best?.id).toBe('nodate');
      expect(matchSeVideos([V('b', 'e1', '2025-01-01'), V('a', 'e1', '2025-01-01')], ['e1']).best?.id).toBe('a');   // stable tie
    });

    it('a video on a mapped event with no link is reported, not matched (real case 2026-12-04)', () => {
      const linked = { ...V('ok', 'e2', '2025-01-01'), url: 'https://x/v.mp4' };
      const m = matchSeVideos([V('blank', 'e1', null, ''), linked], ['e1', 'e2']);
      expect(m.best?.id).toBe('ok');
      expect([m.count, m.noLink]).toEqual([1, 1]);
      expect(matchSeVideos([V('blank', 'e1', null, '')], ['e1'])).toEqual({ all: [], best: null, count: 0, noLink: 1 });
      // a row already saved as auto from that blank video becomes out of date → Apply clears it
      const L = (pvid: string): SavedVideoLink => ({ pvid, url: 'u', shared: 'u', filename: null, eventid: null, linkok: true });
      expect(videoStatus({ videoSource: 'auto', videoLinks: [L('blank')], videoMatchKey: null }, [])).toBe('stale');
    });

    it('several videos: all distinct files kept in order; the same file twice counts once', () => {
      const a = V('a', 'e1', '2025-03-01', 'https://www.dropbox.com/scl/fi/1/x.mp4?rlkey=k&st=1');
      const dup = V('b', 'e1', '2025-02-01', 'https://www.dropbox.com/scl/fi/1/x.mp4?rlkey=k&st=2');   // same file, other st
      const c = V('c', 'e1', '2025-01-01');
      const m = matchSeVideos([c, dup, a], ['e1']);
      expect(m.all.map((v) => v.id)).toEqual(['a', 'c']);
      expect(m.count).toBe(2);
    });
  });

  describe('saved SE video link', () => {
    const actor = { uid: 'u', pid: 'p', name: 'n' };
    const DBX = 'https://www.dropbox.com/scl/fi/abc/se.mp4?rlkey=k&dl=0';
    const PV = (id: string, url = DBX, ev: string | null = 'e1'): ParticipantVideo =>
      ({ id, profileid: 'p1', title: 'SE ' + id, type: 'Event', recordedDate: Date.parse('2025-04-01T06:00:00Z'), eventId: ev, url });
    const row = (over: any = {}) => ({ ...rowOf(ep('R'), meta(), {}), ...over });

    it('reads the source: explicit, or a legacy pasted link → manual, or none', () => {
      expect(readVideoSource({ video_source: 'auto', video_url: 'x' })).toBe('auto');
      expect(readVideoSource({ video_url: 'x' })).toBe('manual');
      expect(readVideoSource({ video_url: null })).toBeNull();
      expect(readVideoSource({ video_source: 'weird' })).toBeNull();
    });

    const L = (pvid: string | null): SavedVideoLink => ({ pvid, url: 'u-' + pvid, shared: 's-' + pvid, filename: null, eventid: null, linkok: true });

    it('saves a Dropbox video like a pasted one; any other link as is, flagged', () => {
      const l = toSavedLink(PV('v1'));
      expect(l.url).toContain('dl.dropboxusercontent.com');
      expect([l.shared, l.filename, l.linkok, l.pvid, l.eventid]).toEqual([DBX, 'se.mp4', true, 'v1', 'e1']);
      const yt = toSavedLink(PV('v2', 'https://youtu.be/xyz'));
      expect([yt.url, yt.filename, yt.linkok]).toEqual(['https://youtu.be/xyz', 'SE v2', false]);
    });

    it('fields: every link in video_links, the FIRST mirrored in video_url (operator choice a)', () => {
      const f = videoLinksFields([toSavedLink(PV('v1')), toSavedLink(PV('v2', 'https://youtu.be/xyz'))], 'auto', 'v1,v2', actor, 'T');
      expect((f['video_links'] as any[]).length).toBe(2);
      expect(String(f['video_url'])).toContain('dl.dropboxusercontent.com');
      expect([f['video_url_shared'], f['video_pvid'], f['video_linkok'], f['video_source'], f['video_matchkey']])
        .toEqual([DBX, 'v1', true, 'auto', 'v1,v2']);
      expect(f['video_setby']).toEqual(actor);
      const none = videoLinksFields([], null, '', actor, 'T');
      expect([none['video_url'], none['video_source'], none['video_pvid'], none['video_links']]).toEqual([null, null, null, []]);
    });

    it('reads video_links, else the single legacy link', () => {
      expect(readVideoLinks({ video_links: [{ pvid: 'a', url: 'u', shared: 's', linkok: false }, { url: '' }] }))
        .toEqual([{ pvid: 'a', url: 'u', shared: 's', filename: null, eventid: null, linkok: false }]);
      expect(readVideoLinks({ video_url: 'd', video_url_shared: 's', video_filename: 'f.mp4' }))
        .toEqual([{ pvid: null, url: 'd', shared: 's', filename: 'f.mp4', eventid: null, linkok: true }]);
      expect(readVideoLinks({})).toEqual([]);
    });

    it('status: auto follows the whole match; manual is only re-asked when the match changes', () => {
      const v1 = PV('v1'), v2 = PV('v2');
      const st = (videoSource: any, links: (string | null)[], videoMatchKey: string | null, m: ParticipantVideo[]) =>
        videoStatus({ videoSource, videoLinks: links.map(L), videoMatchKey }, m);
      expect(st(null, [], null, [])).toBe('ok');
      expect(st(null, [], null, [v1])).toBe('stale');
      expect(st('auto', ['v1', 'v2'], 'v1,v2', [v2, v1])).toBe('ok');
      expect(st('auto', ['v1'], 'v1', [v1, v2])).toBe('stale');           // a second video appeared
      expect(st('auto', ['v1'], 'v1', [])).toBe('stale');                 // auto link with no match → clear
      // manual: one of two removed by hand against match v1,v2 → stays ok while the match is the same
      expect(st('manual', ['v1'], 'v1,v2', [v1, v2])).toBe('ok');
      expect(st('manual', ['v1'], 'v1,v2', [v1, v2, PV('v3')])).toBe('conflict');
      expect(st('manual', [], 'v1', [])).toBe('ok');                       // manual "no video", nothing to offer
      // legacy paste (no match key): differs from a match → conflict
      expect(st('manual', [null], null, [v1])).toBe('conflict');
      expect(matchKey([v2, v1])).toBe('v1,v2');
    });

    it('plan: auto/empty rows are written, manual rows whose match changed need approval', () => {
      const rows = [
        row({ key: 'empty', videoSource: null, videoLinks: [], videoMatchKey: null }),
        row({ key: 'autoOk', videoSource: 'auto', videoLinks: [L('v1')], videoMatchKey: 'v1' }),
        row({ key: 'autoGone', videoSource: 'auto', videoLinks: [L('v0')], videoMatchKey: 'v0' }),
        row({ key: 'manual', videoSource: 'manual', videoLinks: [L('v0')], videoMatchKey: 'v0' }),
        row({ key: 'manualSame', videoSource: 'manual', videoLinks: [], videoMatchKey: 'v1' }),
      ];
      const m: Record<string, ParticipantVideo[]> = { empty: [PV('v1'), PV('v2')], autoOk: [PV('v1')], autoGone: [], manual: [PV('v1')], manualSame: [PV('v1')] };
      const plan = planVideoSync(rows, (r) => m[r.key]);
      expect(plan.writes.map((w) => [w.key, w.videos.map((v) => v.id)])).toEqual([['empty', ['v1', 'v2']], ['autoGone', []]]);
      expect(plan.conflicts.map((c) => c.key)).toEqual(['manual']);
    });

    it('filters on the saved link source and on out-of-date rows', () => {
      const rows = [
        row({ key: 'A', hasVideo: true, videoSource: 'auto', videoStatus: 'ok' }),
        row({ key: 'M', hasVideo: true, videoSource: 'manual', videoStatus: 'conflict' }),
        row({ key: 'N', hasVideo: false, videoSource: 'manual', videoStatus: 'ok' }),
        row({ key: 'S', hasVideo: false, videoSource: null, videoStatus: 'stale' }),
      ];
      const keys = (video: any) => filterRows(rows, { ...EMPTY_FILTER, video }).map((r) => r.key);
      expect(keys('auto')).toEqual(['A']);
      expect(keys('manual')).toEqual(['M']);
      expect(keys('missing')).toEqual(['N', 'S']);
      expect(keys('outofdate')).toEqual(['M', 'S']);
      const multi = [row({ key: 'one', videoLinks: [L('a')] }), row({ key: 'two', videoLinks: [L('a'), L('b')] })];
      expect(filterRows(multi, { ...EMPTY_FILTER, video: 'multiple' }).map((r) => r.key)).toEqual(['two']);
    });

    it('transcript save: an untouched link is not written; a changed one becomes manual', () => {
      const keep = transcriptFields('x'.repeat(250), actor, 'T', false, null, 'DEL', false);
      ['video_url', 'video_source', 'video_pvid'].forEach((k) => expect(k in keep).withContext(k).toBeFalse());
      const changed = transcriptFields('x'.repeat(250), actor, 'T', false, checkVideoLink(DBX), 'DEL', true);
      expect(changed['video_source']).toBe('manual');
      expect(changed['video_pvid']).toBeNull();
      expect((changed['video_links'] as any[]).length).toBe(1);   // a pasted link replaces every saved link
      const cleared = transcriptFields('x'.repeat(250), actor, 'T', false, null, 'DEL', true);
      expect([cleared['video_url'], cleared['video_source']]).toEqual([null, 'manual']);
    });
  });
});
