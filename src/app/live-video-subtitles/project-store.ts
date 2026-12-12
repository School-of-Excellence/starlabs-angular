/**
 * Projects: a video being worked on — like a video editor's project.
 *
 * Normally a project lives in a FOLDER the viewer chooses (Chrome / Edge, File
 * System Access): the video sits in it and the project is a file next to it,
 * `<video name>.lvs.json` (plus `<video name>.srt`, kept up to date). The
 * video is found by its name inside the folder, so the folder can be moved,
 * copied to a hard disk or synced, and opened on another computer with "Open
 * project folder". This browser also keeps a copy of each project it has
 * opened (IndexedDB) for the recent list, with the folder's handle.
 *
 * Without folder support (Safari, Firefox) a project lives only in this
 * browser and remembers the video's file handle, if any.
 *
 * Nothing here leaves the computer until "Update".
 */
import type { SpeechSegment } from './captions';
import type { CategoryId, EventOption, SpeakerRef } from './video-library';

const DB = 'lvs-projects';
const STORE = 'projects';

type FileHandle = any; // FileSystemFileHandle (lib.dom typings vary by TS version)
type DirHandle = any; // FileSystemDirectoryHandle

/** A project file: `<video name>` + this. */
export const PROJECT_EXT = '.lvs.json';
const FORMAT = 'lvs-project';

/** A line's speaker as last decided (null in `speakers` = not decided yet). */
export interface ProjectSpeaker {
  speaker: SpeakerRef | null;
  /** What face matching said. */
  auto: SpeakerRef | null;
  edited: boolean;
}

export interface ProjectMark {
  lineIndexes: number[];
  category: CategoryId;
  mainSpeakers: SpeakerRef[];
  participants: SpeakerRef[];
}

export interface ProjectRecord {
  id: string;
  name: string;
  createdAtMs: number;
  updatedAtMs: number;
  file: { name: string; size: number; lastModified: number; type: string };
  /** Browser-only projects: where the video is (null when this browser can't remember files). */
  handle: FileHandle | null;
  /** Folder projects: the project folder (holds the video and the project file). */
  folder?: DirHandle | null;
  /** Name of the project file in `folder`. */
  projectFile?: string | null;
  settings: { language: string | null; highAccuracy: boolean; namesOn: boolean };
  durationMs: number;
  positionMs: number;
  captions: SpeechSegment[];
  /** Transcribed stretches [startMs, endMs]. */
  done: [number, number][];
  /** Stretches analysed for faces (only when names are on). */
  facesDone?: [number, number][];
  /** Per caption; null = speaker not decided yet. */
  speakers: (ProjectSpeaker | null)[];
  marks: ProjectMark[];
  /** Set once saved to Saved videos ("Update" replaces it). */
  saved: { videoId: string; title: string; event: EventOption | null; atMs: number } | null;
}

/** What a project row shows (no captions). */
export type ProjectSummary = Omit<ProjectRecord, 'captions' | 'speakers' | 'marks' | 'done' | 'facesDone'> & {
  lineCount: number;
  doneMs: number;
  facesDoneMs: number;
  markCount: number;
};

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
}

async function req<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise<T>((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const r = fn(tx.objectStore(STORE));
    r.onsuccess = () => resolve(r.result as T);
    r.onerror = () => reject(r.error);
    tx.oncomplete = () => d.close();
    tx.onabort = () => {
      d.close();
      reject(tx.error);
    };
  });
}

export function summarise(p: ProjectRecord): ProjectSummary {
  const { captions, speakers, marks, done, facesDone, ...rest } = p;
  return {
    ...rest,
    lineCount: captions.length,
    doneMs: done.reduce((a, [s, e]) => a + (e - s), 0),
    facesDoneMs: (facesDone ?? []).reduce((a, [s, e]) => a + (e - s), 0),
    markCount: marks.length,
  };
}

/** A project name made safe as a folder name ('' when nothing usable is left). */
export function safeFolderName(name: string): string {
  return name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .slice(0, 120);
}

export function projectFileName(videoName: string): string {
  return `${videoName}${PROJECT_EXT}`;
}

export function srtFileName(videoName: string): string {
  return `${videoName.replace(/\.[^.]+$/, '')}.srt`;
}

/** The project as written into its folder (no browser handles). */
export function toProjectFile(p: ProjectRecord): string {
  const { handle, folder, projectFile, ...rest } = p;
  return JSON.stringify({ format: FORMAT, version: 1, ...rest });
}

/** Read a project file; null if it isn't one. */
export function fromProjectFile(text: string): Omit<ProjectRecord, 'handle' | 'folder' | 'projectFile'> | null {
  try {
    const d = JSON.parse(text);
    if (d?.format !== FORMAT || typeof d.id !== 'string' || !d.file?.name || !Array.isArray(d.captions)) return null;
    const { format, version, ...rest } = d;
    return {
      ...rest,
      done: Array.isArray(rest.done) ? rest.done : [],
      facesDone: Array.isArray(rest.facesDone) ? rest.facesDone : [],
      speakers: Array.isArray(rest.speakers) ? rest.speakers : [],
      marks: Array.isArray(rest.marks) ? rest.marks : [],
      saved: rest.saved ?? null,
    };
  } catch {
    return null;
  }
}

function isMissing(e: any): boolean {
  return e?.name === 'NotFoundError' || e?.name === 'NotReadableError' || e?.name === 'InvalidStateError';
}

export const ProjectStore = {
  /** This browser can remember where a file is (Chrome / Edge). */
  canRemember(): boolean {
    return typeof window !== 'undefined' && 'showOpenFilePicker' in window;
  },

  /** This browser can keep projects in folders (Chrome / Edge). */
  canUseFolders(): boolean {
    return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  },

  /** Choose a project folder (null if cancelled). `startIn`: open beside this file / in this folder. */
  async pickFolder(startIn?: FileHandle | DirHandle | null): Promise<DirHandle | null> {
    try {
      return await (window as any).showDirectoryPicker({
        id: 'lvs-project',
        mode: 'readwrite',
        ...(startIn ? { startIn } : { startIn: 'videos' }),
      });
    } catch (e: any) {
      if (e?.name === 'AbortError') return null;
      throw e;
    }
  },

  /** Read/write access to a folder ('missing' = moved, renamed or deleted). */
  async folderAccess(dir: DirHandle, ask: boolean): Promise<'ok' | 'needs-permission' | 'missing'> {
    try {
      let perm = await dir.queryPermission?.({ mode: 'readwrite' });
      if (perm !== 'granted' && ask) perm = await dir.requestPermission?.({ mode: 'readwrite' });
      if (perm && perm !== 'granted') return 'needs-permission';
      // Touch it: a moved folder fails here.
      for await (const _ of dir.keys()) break;
      return 'ok';
    } catch (e: any) {
      if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return 'needs-permission';
      return 'missing';
    }
  },

  /** The video `name` in `dir`, or null if it isn't there. */
  async videoIn(dir: DirHandle, name: string): Promise<File | null> {
    try {
      return await (await dir.getFileHandle(name)).getFile();
    } catch (e: any) {
      if (isMissing(e) || e?.name === 'TypeMismatchError') return null;
      throw e;
    }
  },

  /** Is `file` (a handle) inside `dir`? */
  async contains(dir: DirHandle, file: FileHandle | null): Promise<boolean> {
    try {
      const path = file ? await dir.resolve?.(file) : null;
      return Array.isArray(path) && path.length === 1;
    } catch {
      return false;
    }
  },

  /** Copy `file` into `dir` (same name), reporting 0–100. */
  async copyInto(dir: DirHandle, file: File, onPct: (pct: number) => void): Promise<void> {
    const fh = await dir.getFileHandle(file.name, { create: true });
    const out = await fh.createWritable();
    try {
      const reader = file.stream().getReader();
      let done = 0;
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        await out.write(value);
        done += value.byteLength;
        onPct(Math.round((done / Math.max(1, file.size)) * 100));
      }
      await out.close();
    } catch (e) {
      await out.abort?.().catch(() => undefined);
      throw e;
    }
  },

  async writeText(dir: DirHandle, name: string, text: string): Promise<void> {
    const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await out.write(text);
    await out.close();
  },

  async removeFile(dir: DirHandle, name: string): Promise<void> {
    await dir.removeEntry(name).catch(() => undefined);
  },

  /** Every project file in `dir`. */
  async projectsIn(dir: DirHandle): Promise<{ name: string; project: NonNullable<ReturnType<typeof fromProjectFile>> }[]> {
    const out: { name: string; project: NonNullable<ReturnType<typeof fromProjectFile>> }[] = [];
    for await (const [name, h] of dir.entries()) {
      if (h.kind !== 'file' || !name.endsWith(PROJECT_EXT)) continue;
      const p = fromProjectFile(await (await h.getFile()).text());
      if (p) out.push({ name, project: p });
    }
    return out;
  },

  /** The project file `name` in `dir` (null if gone / not a project). */
  async readProject(dir: DirHandle, name: string): Promise<ReturnType<typeof fromProjectFile>> {
    try {
      return fromProjectFile(await (await (await dir.getFileHandle(name)).getFile()).text());
    } catch (e: any) {
      if (isMissing(e)) return null;
      throw e;
    }
  },

  async list(): Promise<ProjectSummary[]> {
    const all = await req<ProjectRecord[]>('readonly', (s) => s.getAll());
    return all.map(summarise).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  },

  get(id: string): Promise<ProjectRecord | undefined> {
    return req<ProjectRecord | undefined>('readonly', (s) => s.get(id));
  },

  put(p: ProjectRecord): Promise<unknown> {
    return req('readwrite', (s) => s.put(p));
  },

  delete(id: string): Promise<unknown> {
    return req('readwrite', (s) => s.delete(id));
  },

  /** Pick a video with the system picker; null if cancelled. */
  async pick(): Promise<{ file: File; handle: FileHandle } | null> {
    try {
      const [handle] = await (window as any).showOpenFilePicker({
        id: 'lvs-video',
        types: [{ description: 'Video', accept: { 'video/*': ['.mp4', '.webm', '.mov', '.m4v', '.mkv'] } }],
        excludeAcceptAllOption: false,
        multiple: false,
      });
      return { file: await handle.getFile(), handle };
    } catch (e: any) {
      if (e?.name === 'AbortError') return null;
      throw e;
    }
  },

  /** The handle behind a dropped file (Chrome / Edge), if any. */
  async fromDrop(item: DataTransferItem | undefined): Promise<FileHandle | null> {
    try {
      const h = await (item as any)?.getAsFileSystemHandle?.();
      return h && h.kind === 'file' ? h : null;
    } catch {
      return null;
    }
  },

  /**
   * The video behind `handle`. `ask` = may show the browser's "allow access"
   * prompt (needs a click). 'missing' = moved, renamed or deleted.
   */
  async open(
    handle: FileHandle | null,
    ask: boolean,
  ): Promise<{ state: 'ok'; file: File } | { state: 'missing' | 'needs-permission' | 'no-handle' }> {
    if (!handle) return { state: 'no-handle' };
    try {
      let perm = await handle.queryPermission?.({ mode: 'read' });
      if (perm !== 'granted' && ask) perm = await handle.requestPermission?.({ mode: 'read' });
      if (perm && perm !== 'granted') return { state: 'needs-permission' };
      return { state: 'ok', file: await handle.getFile() };
    } catch (e: any) {
      if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return { state: 'needs-permission' };
      return { state: 'missing' };
    }
  },
};

/** Same file as the project's? (name, size and last change). */
export function sameFile(want: ProjectRecord['file'], file: File): 'same' | 'changed' | 'other' {
  if (file.name !== want.name) return 'other';
  if (file.size === want.size && file.lastModified === want.lastModified) return 'same';
  return file.size === want.size ? 'same' : 'changed';
}
