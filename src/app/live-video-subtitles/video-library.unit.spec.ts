// video-library.unit.spec.ts — unit tests for saved videos: the .srt with names, speaker corrections, segment rules.
//
// WHY UNIT: these are the rules a reviewer's work depends on — a speaker change must reach the .srt and the
// segments that list that person, and a segment must never have someone as both main speaker and participant.
// The screens around them only call these.
import {
  CATEGORIES,
  correctText,
  filterEvents,
  filterVideos,
  matchingLines,
  speakersOf,
  participantsOf,
  mainSpeakersOf,
  groupByParticipant,
  speakersAcross,
  eventsOf,
  categoriesOf,
  SavedLine,
  SavedVideo,
  missingRanges,
  renameAll,
  resolveLiveKey,
  LineDraft,
  Segment,
  SpeakerRef,
  linesToReassign,
  peopleIn,
  profileSpeaker,
  reassign,
  renameInSegment,
  resolveDraftSpeakers,
  savedSrt,
  segmentByLine,
  segmentProblem,
  segmentsForSave,
  spanOf,
  toSavedLines,
  toggleSelection,
  unknownSpeaker,
} from './video-library';

const ANU = profileSpeaker('p-anu', 'Anu', null);
const RAVI = profileSpeaker('p-ravi', 'Ravi', null);
const U1 = unknownSpeaker(1);

function drafts(): LineDraft[] {
  return [
    { startMs: 0, endMs: 2000, text: ' Hello everyone ', speaker: ANU },
    { startMs: 2100, endMs: 4000, text: 'Can you hear me?', speaker: U1 },
    { startMs: 4200, endMs: 6000, text: 'Yes we can', speaker: U1 },
    { startMs: 6100, endMs: 8000, text: 'Great', speaker: null },
  ];
}

describe('video library', () => {
  it('LVL-U-1 lists the ten categories in the operator order', () => {
    expect(CATEGORIES.map((c) => c.label)).toEqual([
      'Consultation',
      'Directive',
      'Change work',
      'Q&A',
      'Education',
      'Activity',
      'Demo',
      'Story',
      'Breakthrough',
      'Check with A&H',
    ]);
  });

  it('LVL-U-2 gives lines ordered ids and keeps the face-matched speaker as autoSpeaker', () => {
    const lines = toSavedLines(drafts());
    expect(lines.map((l) => l.id)).toEqual(['l00001', 'l00002', 'l00003', 'l00004']);
    expect(lines[0].text).toBe('Hello everyone');
    expect(lines[1].autoSpeaker).toEqual(U1);
    expect(lines.every((l) => !l.edited)).toBeTrue();
  });

  it('LVL-U-3 writes the speaker name in front of each .srt line, and none when there is no speaker', () => {
    const srt = savedSrt(toSavedLines(drafts()));
    expect(srt).toContain('1\n00:00:00,000 --> 00:00:02,000\nAnu: Hello everyone\n');
    expect(srt).toContain('Unknown 1: Can you hear me?');
    expect(srt).toContain('4\n00:00:06,100 --> 00:00:08,000\nGreat\n');
  });

  it('LVL-U-24 corrected words reach the .srt; the transcribed ones are kept until they are put back', () => {
    const lines = toSavedLines(drafts());
    expect(lines[1].autoText).toBeNull();
    const fixed = { ...lines[1], ...correctText(lines[1], ' Can you\n hear  us? ') };
    expect(fixed.text).toBe('Can you hear us?');
    expect(fixed.autoText).toBe('Can you hear me?');
    expect(savedSrt([fixed])).toContain('Unknown 1: Can you hear us?\n');
    // A second change still remembers the first words, and putting them back clears the mark.
    const again = { ...fixed, ...correctText(fixed, 'Can everyone hear us?') };
    expect(again.autoText).toBe('Can you hear me?');
    expect(correctText(again, again.autoText!)).toEqual({ text: 'Can you hear me?', autoText: null });
    // Corrected while processing: saved with the line.
    expect(toSavedLines([{ ...drafts()[0], text: 'Hi', autoText: 'Hello everyone' }])[0].autoText).toBe('Hello everyone');
  });

  it('LVL-U-4 counts people by lines, leaving out lines without a speaker', () => {
    const p = peopleIn(toSavedLines(drafts()));
    expect(p.map((x) => [x.speaker.name, x.lines])).toEqual([
      ['Unknown 1', 2],
      ['Anu', 1],
    ]);
  });

  it('LVL-U-5 changes one line, or every line by the same speaker', () => {
    const lines = toSavedLines(drafts());
    expect(linesToReassign(lines, lines[1], false).map((l) => l.id)).toEqual(['l00002']);
    expect(linesToReassign(lines, lines[1], true).map((l) => l.id)).toEqual(['l00002', 'l00003']);
    // A line with no speaker has no "same speaker" lines: only itself.
    expect(linesToReassign(lines, lines[3], true).map((l) => l.id)).toEqual(['l00004']);

    const next = reassign(lines, new Set(['l00002', 'l00003']), RAVI);
    expect(next[1].speaker).toEqual(RAVI);
    expect(next[1].edited).toBeTrue();
    expect(next[1].autoSpeaker).toEqual(U1);
    expect(next[0]).toBe(lines[0]);
    expect(savedSrt(next)).toContain('Ravi: Yes we can');
  });

  it('LVL-U-6 renaming a person updates the segments that list them, without duplicates or overlap', () => {
    const seg: Segment = {
      id: 's1',
      category: 'qa',
      lineIds: ['l00001', 'l00002'],
      startMs: 0,
      endMs: 4000,
      mainSpeakers: [ANU],
      participants: [U1, RAVI],
    };
    // Unknown 1 turns out to be Ravi: listed once.
    expect(renameInSegment(seg, U1.key, RAVI).participants).toEqual([RAVI]);
    // Unknown 1 turns out to be Anu (already main): dropped from participants.
    const asAnu = renameInSegment(seg, U1.key, ANU);
    expect(asAnu.mainSpeakers).toEqual([ANU]);
    expect(asAnu.participants).toEqual([RAVI]);
    // Cleared: removed.
    expect(renameInSegment(seg, U1.key, null).participants).toEqual([RAVI]);
  });

  it('LVL-U-7 shift-click ticks a range and skips lines already in a segment', () => {
    const order = ['a', 'b', 'c', 'd', 'e'];
    let sel = toggleSelection(new Set(), order, 'b', null, false);
    expect([...sel]).toEqual(['b']);
    sel = toggleSelection(sel, order, 'e', 'b', true, new Set(['d']));
    expect([...sel].sort()).toEqual(['b', 'c', 'e']);
    sel = toggleSelection(sel, order, 'c', 'e', false);
    expect([...sel].sort()).toEqual(['b', 'e']);
    // A locked line can't be ticked.
    expect(toggleSelection(sel, order, 'd', 'e', false, new Set(['d'])).has('d')).toBeFalse();
  });

  it('LVL-U-8 a segment needs lines, a category and a main speaker, and no one in both roles', () => {
    expect(segmentProblem(0, 'qa', [ANU], [])).toContain('Select');
    expect(segmentProblem(2, null, [ANU], [])).toContain('category');
    expect(segmentProblem(2, 'qa', [], [RAVI])).toContain('main speaker');
    expect(segmentProblem(2, 'qa', [ANU], [ANU])).toContain('both');
    expect(segmentProblem(2, 'story', [ANU, RAVI], [])).toBeNull();
    expect(segmentProblem(2, 'qa', [ANU], [RAVI, U1])).toBeNull();
  });

  it('LVL-U-9 a segment spans its lines and each line maps to its segment', () => {
    const lines = toSavedLines(drafts());
    expect(spanOf(lines, new Set(['l00002', 'l00004']))).toEqual({ startMs: 2100, endMs: 8000 });
    expect(spanOf(lines, new Set())).toBeNull();
    const seg = { id: 's1', lineIds: ['l00002', 'l00003'] } as Segment;
    const m = segmentByLine([seg]);
    expect(m.get('l00003')).toBe(seg);
    expect(m.has('l00001')).toBeFalse();
  });

  it('LVL-U-10 unknown people get stable person keys', () => {
    const s: SpeakerRef = unknownSpeaker(3);
    expect(s).toEqual({ key: 'person:3', profileId: null, name: 'Unknown 3', imageUrl: null });
  });

  it('LVL-U-11 categories marked while processing are saved against the saved line ids and times', () => {
    const lines = toSavedLines(drafts());
    const segs = segmentsForSave(
      [
        { lineIndexes: [2, 1], category: 'qa', mainSpeakers: [ANU], participants: [] },
        { lineIndexes: [9], category: 'story', mainSpeakers: [ANU], participants: [] }, // its lines are gone
      ],
      lines,
    );
    expect(segs.length).toBe(1);
    expect(segs[0].lineIds).toEqual(['l00002', 'l00003']);
    expect([segs[0].startMs, segs[0].endMs]).toEqual([2100, 6000]);
  });

  it('LVL-U-12 speakers chosen while processing become the names the saved lines use', () => {
    // While processing, people are keyed by face-tracker id; "Unknown" numbers are only fixed at save.
    const byPerson = new Map<string, SpeakerRef>([
      ['pid:7', unknownSpeaker(2)],
      ['pid:3', ANU],
    ]);
    const live = (k: string, name: string, profileId: string | null = null): SpeakerRef => ({ key: k, profileId, name, imageUrl: null });
    expect(resolveDraftSpeakers([live('pid:7', 'Unknown 1'), live('pid:3', 'Anu', 'p-anu')], byPerson)).toEqual([
      unknownSpeaker(2),
      ANU,
    ]);
    // Someone no saved line names any more keeps their name under a key of their own (never merged with others).
    expect(resolveDraftSpeakers([live('pid:9', 'Unknown 4')], byPerson)).toEqual([live('gone:pid:9', 'Unknown 4')]);
  });

  it('LVL-U-13 renames follow a chain to the final speaker, and a loop stops', () => {
    const renames = new Map<string, string>([
      ['pid:1', 'pid:2'],
      ['pid:2', 'prof:abc'],
      ['pid:5', 'pid:6'],
      ['pid:6', 'pid:5'],
    ]);
    expect(resolveLiveKey('pid:1', renames)).toBe('prof:abc');
    expect(resolveLiveKey('pid:3', renames)).toBe('pid:3');
    expect(resolveLiveKey('ref:person:2', renames)).toBe('ref:person:2');
    expect(['pid:5', 'pid:6']).toContain(resolveLiveKey('pid:5', renames));
  });

  it('LVL-U-15 renameAll moves everyone said as X, and renaming back undoes it', () => {
    const keys = ['pid:1', 'pid:2', 'ref:person:1', 'prof:A', 'prof:B'];
    let r = renameAll(new Map(), keys, 'pid:1', 'prof:A');
    expect(resolveLiveKey('pid:1', r)).toBe('prof:A');
    expect(resolveLiveKey('pid:2', r)).toBe('pid:2');
    // Everyone now Asha → Ravi (the line fixed to Asha by hand too).
    r = renameAll(r, keys, 'prof:A', 'prof:B');
    expect(resolveLiveKey('pid:1', r)).toBe('prof:B');
    expect(resolveLiveKey('prof:A', r)).toBe('prof:B');
    // …and back to Asha: no loop, both resolve to Asha.
    r = renameAll(r, keys, 'prof:B', 'prof:A');
    expect(resolveLiveKey('pid:1', r)).toBe('prof:A');
    expect(resolveLiveKey('prof:B', r)).toBe('prof:A');
    expect(resolveLiveKey('prof:A', r)).toBe('prof:A');
    // To nobody.
    r = renameAll(r, keys, 'prof:A', 'none');
    expect(resolveLiveKey('pid:1', r)).toBe('none');
  });

  it('LVL-U-16 events filter by name, newest first as given, capped', () => {
    const ev = (id: string, name: string) => ({ id, name, startMs: 0 });
    const list = [ev('a', 'Bangalore Retreat'), ev('b', 'Delhi Talk'), ev('c', 'Bangalore Camp')];
    expect(filterEvents(list, 'bangalore').map((e) => e.id)).toEqual(['a', 'c']);
    expect(filterEvents(list, '  ').length).toBe(3);
    expect(filterEvents(list, '', 2).length).toBe(2);
  });

  it('LVL-U-14 a line corrected while processing keeps what face matching said', () => {
    const auto = unknownSpeaker(1);
    const fixed = profileSpeaker('p9', 'Asha', '');
    const [a, b] = toSavedLines([
      { startMs: 0, endMs: 1000, text: 'hi', speaker: fixed, autoSpeaker: auto, edited: true },
      { startMs: 1000, endMs: 2000, text: 'there', speaker: auto },
    ]);
    expect(a.speaker).toEqual(fixed);
    expect(a.autoSpeaker).toEqual(auto);
    expect(a.edited).toBeTrue();
    expect(b.autoSpeaker).toEqual(auto);
    expect(b.edited).toBeFalse();
  });

  it('LVL-U-17 missing parts are the gaps in what was transcribed', () => {
    expect(missingRanges([], 60000)).toEqual([[0, 60000]]);
    expect(missingRanges([[0, 60000]], 60000)).toEqual([]);
    // Unsorted and overlapping ranges, a gap in the middle and at the end.
    expect(missingRanges([[30000, 40000], [0, 20000], [15000, 25000]], 60000)).toEqual([
      [25000, 30000],
      [40000, 60000],
    ]);
    // A start that was skipped; tiny gaps (rounding) don't count.
    expect(missingRanges([[10000, 59950]], 60000)).toEqual([[0, 10000]]);
    expect(missingRanges([[0, 5000], [5040, 60000]], 60000)).toEqual([]);
  });

  it('LVL-U-18 saved videos filter by any chosen category and by event', () => {
    const v = (id: string, categories: string[] | null, eventId: string | null, eventName: string | null = null) =>
      ({ id, categories, eventId, eventName }) as SavedVideo;
    const list = [
      v('a', ['qa', 'story'], 'e1', 'Retreat'),
      v('b', ['demo'], 'e2', 'Bootcamp'),
      v('c', [], null),
      v('d', null, 'e1', 'Retreat'),
    ];
    const ids = (f: { categories: string[]; event: string }) =>
      filterVideos(list, { categories: new Set(f.categories), event: f.event }).map((x) => x.id);
    expect(ids({ categories: [], event: '' })).toEqual(['a', 'b', 'c', 'd']);
    expect(ids({ categories: ['story', 'demo'], event: '' })).toEqual(['a', 'b']);
    expect(ids({ categories: [], event: 'e1' })).toEqual(['a', 'd']);
    expect(ids({ categories: ['qa'], event: 'e2' })).toEqual([]);
    expect(ids({ categories: [], event: 'none' })).toEqual(['c']);
    expect(eventsOf(list)).toEqual([
      { id: 'e2', name: 'Bootcamp', count: 1 },
      { id: 'e1', name: 'Retreat', count: 2 },
    ]);
    expect(categoriesOf([{ category: 'story' }, { category: 'qa' }, { category: 'story' }])).toEqual(['qa', 'story']);
  });

  it('LVL-U-19 speakers of a video: profiles only, most lines first; across videos with counts', () => {
    const asha = profileSpeaker('p-asha', 'Asha', null);
    const ravi = profileSpeaker('p-ravi', 'Ravi', null);
    const lines = [asha, ravi, ravi, unknownSpeaker(1), null].map((speaker) => ({ speaker }));
    expect(speakersOf(lines)).toEqual([
      { id: 'p-ravi', name: 'Ravi' },
      { id: 'p-asha', name: 'Asha' },
    ]);
    const v = (id: string, speakers: { id: string; name: string }[] | null) => ({ id, speakers }) as SavedVideo;
    const list = [v('a', [{ id: 'p-asha', name: 'Asha' }]), v('b', [{ id: 'p-asha', name: 'Asha' }, { id: 'p-ravi', name: 'Ravi' }]), v('c', null)];
    expect(speakersAcross(list)).toEqual([
      { id: 'p-asha', name: 'Asha', count: 2 },
      { id: 'p-ravi', name: 'Ravi', count: 1 },
    ]);
    const ids = filterVideos(list, { categories: new Set(), event: '', speakers: new Set(['p-ravi']) }).map((x) => x.id);
    expect(ids).toEqual(['b']);
  });

  it('LVL-U-20 matching subtitles: in a chosen category and said by a chosen person', () => {
    const asha = profileSpeaker('p-asha', 'Asha', null);
    const ravi = profileSpeaker('p-ravi', 'Ravi', null);
    const line = (id: string, startMs: number, speaker: SpeakerRef | null) =>
      ({ id, index: 0, startMs, endMs: startMs + 1000, text: id, speaker, autoSpeaker: null, edited: false }) as SavedLine;
    const lines = [line('l3', 3000, asha), line('l1', 1000, asha), line('l2', 2000, ravi), line('l4', 4000, null)];
    const segs = [{ category: 'story', lineIds: ['l1', 'l2'] }, { category: 'qa', lineIds: ['l4'] }];
    const ids = (c: string[], p: string[]) => matchingLines(lines, segs, new Set(c), new Set(p)).map((m) => `${m.line.id}:${m.category}`);
    expect(ids([], [])).toEqual([]);
    expect(ids(['story'], [])).toEqual(['l1:story', 'l2:story']);
    expect(ids([], ['p-asha'])).toEqual(['l1:story', 'l3:null']);
    expect(ids(['story'], ['p-asha'])).toEqual(['l1:story']);
    expect(ids(['qa', 'story'], ['p-ravi'])).toEqual(['l2:story']);
  });

  it('LVL-U-21 participants: from the categories, filter videos and subtitles', () => {
    const asha = profileSpeaker('p-asha', 'Asha', null);
    const ravi = profileSpeaker('p-ravi', 'Ravi', null);
    const segs = [
      { category: 'qa', lineIds: ['l1'], participants: [asha, unknownSpeaker(2)] },
      { category: 'story', lineIds: ['l2', 'l3'], participants: [asha, ravi] },
    ];
    expect(participantsOf(segs)).toEqual([
      { id: 'p-asha', name: 'Asha' },
      { id: 'p-ravi', name: 'Ravi' },
    ]);
    const line = (id: string, speaker: SpeakerRef | null) =>
      ({ id, index: 0, startMs: Number(id.slice(1)) * 1000, endMs: 0, text: id, speaker, autoSpeaker: null, edited: false }) as SavedLine;
    const lines = [line('l1', ravi), line('l2', asha), line('l3', ravi), line('l4', ravi)];
    const ids = (c: string[], sp: string[], pa: string[]) =>
      matchingLines(lines, segs, new Set(c), new Set(sp), new Set(pa)).map((m) => m.line.id);
    expect(ids([], [], ['p-ravi'])).toEqual(['l2', 'l3']);
    expect(ids([], [], ['p-asha'])).toEqual(['l1', 'l2', 'l3']);
    expect(ids(['qa'], [], ['p-asha'])).toEqual(['l1']);
    expect(ids([], ['p-ravi'], ['p-asha'])).toEqual(['l1', 'l3']);
    const v = (id: string, participants: { id: string; name: string }[] | null) => ({ id, participants }) as SavedVideo;
    const vids = [v('a', [{ id: 'p-ravi', name: 'Ravi' }]), v('b', []), v('c', null)];
    expect(filterVideos(vids, { categories: new Set(), event: '', participants: new Set(['p-ravi']) }).map((x) => x.id)).toEqual(['a']);
  });

  it('LVL-U-22 categories grouped by participant, by name, unmatched last', () => {
    const asha = profileSpeaker('p-asha', 'Asha', null);
    const ravi = profileSpeaker('p-ravi', 'Ravi', null);
    const vid = (id: string, at: number) => ({ id, createdAtMs: at }) as SavedVideo;
    const seg = (id: string, category: string, startMs: number, participants: SpeakerRef[]) =>
      ({ id, category, startMs, endMs: startMs + 1, lineIds: [], mainSpeakers: [], participants }) as unknown as Segment;
    const old = vid('old', 1);
    const recent = vid('new', 2);
    const entries = [
      { video: old, segment: seg('s1', 'story', 0, [ravi, asha]) },
      { video: recent, segment: seg('s2', 'qa', 5, [asha]) },
      { video: recent, segment: seg('s3', 'qa', 1, [unknownSpeaker(1)]) },
    ];
    const g = groupByParticipant(entries);
    expect(g.map((x) => `${x.name}:${x.entries.map((e) => e.segment.id).join(',')}`)).toEqual([
      'Asha:s2,s1',
      'Ravi:s1',
      'No participant with a profile:s3',
    ]);
    expect(g[0].byCategory).toEqual([{ id: 'qa', count: 1 }, { id: 'story', count: 1 }]);
    expect(g[0].videoCount).toBe(2);
    expect(groupByParticipant(entries, new Set(['qa'])).map((x) => x.name)).toEqual(['Asha', 'No participant with a profile']);
    expect(groupByParticipant(entries, new Set(), new Set(['p-ravi'])).map((x) => x.name)).toEqual(['Ravi']);
  });

  it('LVL-U-23 main speakers: from the categories, filter videos, subtitles and the grouping', () => {
    const asha = profileSpeaker('p-asha', 'Asha', null);
    const ravi = profileSpeaker('p-ravi', 'Ravi', null);
    const segs = [
      { id: 's1', category: 'qa', lineIds: ['l1'], mainSpeakers: [asha], participants: [ravi], startMs: 0, endMs: 1 },
      { id: 's2', category: 'story', lineIds: ['l2'], mainSpeakers: [ravi], participants: [ravi], startMs: 2, endMs: 3 },
    ] as unknown as Segment[];
    expect(mainSpeakersOf(segs)).toEqual([
      { id: 'p-asha', name: 'Asha' },
      { id: 'p-ravi', name: 'Ravi' },
    ]);
    const line = (id: string) => ({ id, index: 0, startMs: 0, endMs: 0, text: id, speaker: asha, autoSpeaker: null, edited: false }) as SavedLine;
    const ids = (main: string[], parts: string[] = []) =>
      matchingLines([line('l1'), line('l2')], segs, new Set(), new Set(), new Set(parts), new Set(main)).map((m) => m.line.id);
    // Asha is marked main speaker of s1 and says both lines → both.
    expect(ids(['p-asha'])).toEqual(['l1', 'l2']);
    expect(ids(['p-ravi'], ['p-ravi'])).toEqual(['l2']);
    const v = { id: 'v', createdAtMs: 1 } as SavedVideo;
    const g = groupByParticipant(segs.map((segment) => ({ video: v, segment })), new Set(), new Set(), new Set(['p-asha']));
    expect(g.map((x) => `${x.name}:${x.entries.map((e) => e.segment.id).join(',')}`)).toEqual(['Ravi:s1']);
    // Saying a line in a category counts as main speaker too.
    const said = groupByParticipant(
      segs.map((segment) => ({ video: v, segment, saidBy: segment.id === 's2' ? ['p-asha'] : [] })),
      new Set(),
      new Set(),
      new Set(['p-asha']),
    );
    expect(said.map((x) => `${x.name}:${x.entries.map((e) => e.segment.id).join(',')}`)).toEqual(['Ravi:s1,s2']);
    const vids = [{ id: 'a', mainSpeakers: [{ id: 'p-asha', name: 'Asha' }] }, { id: 'b', mainSpeakers: null }] as SavedVideo[];
    expect(filterVideos(vids, { categories: new Set(), event: '', mainSpeakers: new Set(['p-asha']) }).map((x) => x.id)).toEqual(['a']);
    // Saying lines counts too.
    const sayer = [{ id: 'c', mainSpeakers: [], speakers: [{ id: 'p-asha', name: 'Asha' }] }] as unknown as SavedVideo[];
    expect(filterVideos(sayer, { categories: new Set(), event: '', mainSpeakers: new Set(['p-asha']) }).map((x) => x.id)).toEqual(['c']);
  });
});
