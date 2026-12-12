import { ProjectRecord, fromProjectFile, summarise, projectFileName, safeFolderName, sameFile, srtFileName, toProjectFile } from './project-store';

const rec = (over: Partial<ProjectRecord> = {}): ProjectRecord => ({
  id: 'p1',
  name: 'Session 12',
  createdAtMs: 1,
  updatedAtMs: 2,
  file: { name: 'Session 12.mp4', size: 100, lastModified: 5, type: 'video/mp4' },
  handle: { kind: 'file' },
  folder: { kind: 'directory', name: 'Session 12' },
  projectFile: 'Session 12.mp4.lvs.json',
  settings: { language: 'en', highAccuracy: true, namesOn: true },
  durationMs: 45000,
  positionMs: 14000,
  captions: [{ startMs: 0, endMs: 1000, text: 'hi' }],
  done: [[0, 30000]],
  speakers: [{ speaker: { key: 'person:1', profileId: null, name: 'Unknown 1', imageUrl: null }, auto: null, edited: false }],
  marks: [{ lineIndexes: [0], category: 'story', mainSpeakers: [], participants: [] }],
  saved: null,
  ...over,
});

describe('project folder files', () => {
  it('LVP-U-1 a project file round-trips, without the browser handles', () => {
    const text = toProjectFile(rec());
    expect(text).not.toContain('"handle"');
    expect(text).not.toContain('"folder"');
    const back = fromProjectFile(text)!;
    expect(back.id).toBe('p1');
    expect(back.captions).toEqual([{ startMs: 0, endMs: 1000, text: 'hi' }]);
    expect(back.done).toEqual([[0, 30000]]);
    expect(back.speakers[0]!.speaker!.name).toBe('Unknown 1');
    expect(back.marks[0].category).toBe('story');
    expect(back.positionMs).toBe(14000);
  });

  it('LVP-U-2 anything that is not a project file is refused', () => {
    expect(fromProjectFile('not json')).toBeNull();
    expect(fromProjectFile('{"format":"other","id":"x"}')).toBeNull();
    expect(fromProjectFile(JSON.stringify({ format: 'lvs-project', version: 1, id: 'x' }))).toBeNull();
  });

  it('LVP-U-3 files are named after the video', () => {
    expect(projectFileName('Talk.mp4')).toBe('Talk.mp4.lvs.json');
    expect(srtFileName('Talk.final.mp4')).toBe('Talk.final.srt');
  });

  it('LVP-U-4 the same video is recognised; another name is not', () => {
    const want = rec().file;
    const f = (name: string, size: number) => new File([new Uint8Array(size)], name, { lastModified: 5 });
    expect(sameFile(want, f('Session 12.mp4', 100))).toBe('same');
    expect(sameFile(want, f('Session 12.mp4', 90))).toBe('changed');
    expect(sameFile(want, f('Other.mp4', 100))).toBe('other');
  });

  it('LVP-U-5 a project name becomes a safe folder name', () => {
    expect(safeFolderName('  Bangalore Retreat  Day 1 ')).toBe('Bangalore Retreat Day 1');
    expect(safeFolderName('Q&A: 12/12 "live"?')).toBe('Q&A 12 12 live');
    expect(safeFolderName('..hidden.')).toBe('hidden');
    expect(safeFolderName(' / ')).toBe('');
  });

  it('LVP-U-6 face progress is kept in the project file and counted', () => {
    const r = rec({ facesDone: [[0, 1000], [2000, 2500]] });
    const back = fromProjectFile(toProjectFile(r))!;
    expect(back.facesDone).toEqual([[0, 1000], [2000, 2500]]);
    expect(summarise(r).facesDoneMs).toBe(1500);
    // Older project files have none.
    const old = JSON.parse(toProjectFile(rec()));
    delete old.facesDone;
    expect(fromProjectFile(JSON.stringify(old))!.facesDone).toEqual([]);
  });
});
