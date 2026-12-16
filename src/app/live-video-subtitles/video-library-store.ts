import { EnvironmentInjector, Injectable, inject, runInInjectionContext } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import {
  Firestore,
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from '@angular/fire/firestore';
import { Storage, getDownloadURL, ref, uploadString } from '@angular/fire/storage';

import {
  DraftSegment,
  EVENTS,
  EventOption,
  LineDraft,
  SavedLine,
  SavedVideo,
  Segment,
  SpeakerRef,
  VIDEOS,
  Who,
  categoriesOf,
  speakersOf,
  participantsOf,
  mainSpeakersOf,
  savedSrt,
  segmentsForSave,
  toSavedLines,
} from './video-library';

/** Firestore allows 500 writes a batch. */
const BATCH = 450;

export interface SaveRequest {
  /** The saved video to replace (an update from its project); none = a new one. */
  videoId?: string | null;
  /** Optional event the subtitles and categories belong to. */
  event?: EventOption | null;
  file: File;
  title: string;
  durationMs: number;
  language: string | null;
  lines: LineDraft[];
  /** Categories marked while it was processing (speakers already as the lines name them). */
  segments?: DraftSegment[];
}

/** Reads and writes saved videos (see video-library.ts for the layout). */
@Injectable({ providedIn: 'root' })
export class VideoLibraryStore {
  private readonly firestore = inject(Firestore);
  private readonly storage = inject(Storage);
  private readonly auth = inject(Auth);
  private readonly injector = inject(EnvironmentInjector);

  private run<T>(fn: () => Promise<T>): Promise<T> {
    return runInInjectionContext(this.injector, fn);
  }

  private who(): Who | null {
    const u = this.auth.currentUser;
    return u ? { uid: u.uid, name: u.displayName || u.email || u.uid } : null;
  }

  /**
   * Store the subtitles: every line with its speaker, the categories, the
   * .srt, then the video record (last, so the list never shows a half-saved
   * video). With `videoId` this is an update: that video's lines and
   * categories are replaced. The video file itself is NOT uploaded — only its
   * name and size are kept. Who saved it and when goes on the record, the
   * .srt and each category, and a line is added to the video's history.
   */
  async save(req: SaveRequest, onProgress: (pct: number, stage: string) => void): Promise<string> {
    return this.run(async () => {
      const by = this.who();
      const updating = !!req.videoId;
      const id = req.videoId || doc(collection(this.firestore, VIDEOS)).id;
      const srtPath = `${VIDEOS}/${id}/subtitles.srt`;
      const contentType = req.file.type || 'video/mp4';
      const ev = req.event ?? null;

      if (updating) {
        onProgress(2, 'Clearing the old subtitles');
        for (const sub of ['lines', 'segments']) {
          const snap = await getDocs(collection(this.firestore, VIDEOS, id, sub));
          for (let i = 0; i < snap.docs.length; i += BATCH) {
            const b = writeBatch(this.firestore);
            for (const d of snap.docs.slice(i, i + BATCH)) b.delete(d.ref);
            await b.commit();
          }
        }
      }

      const lines = toSavedLines(req.lines);
      for (let i = 0; i < lines.length; i += BATCH) {
        onProgress(5 + Math.round((i / Math.max(1, lines.length)) * 80), 'Saving the subtitles');
        const b = writeBatch(this.firestore);
        for (const l of lines.slice(i, i + BATCH)) b.set(doc(this.firestore, VIDEOS, id, 'lines', l.id), l);
        await b.commit();
      }
      const segs = segmentsForSave(req.segments ?? [], lines);
      if (segs.length) {
        onProgress(85, 'Saving the categories');
        const b = writeBatch(this.firestore);
        for (const sg of segs) {
          const r = doc(collection(this.firestore, VIDEOS, id, 'segments'));
          b.set(r, { ...segmentData({ ...sg, id: r.id }, by, ev?.id ?? null), createdAt: serverTimestamp(), createdBy: by });
        }
        await b.commit();
      }
      onProgress(90, 'Saving the .srt');
      await this.writeSrt(srtPath, savedSrt(lines), by);
      onProgress(97, 'Saving the video');

      const record: Record<string, unknown> = {
        title: req.title.trim() || req.file.name,
        fileName: req.file.name,
        contentType,
        srtPath,
        sizeBytes: req.file.size,
        durationMs: Math.round(req.durationMs),
        language: req.language,
        lineCount: lines.length,
        segmentCount: segs.length,
        categories: categoriesOf(segs),
        ...participantFields(segs),
        ...speakerFields(lines),
        ...eventFields(this.firestore, ev),
        updatedAt: serverTimestamp(),
        updatedBy: by,
        srtSavedAt: serverTimestamp(),
        srtSavedBy: by,
      };
      if (!updating) {
        record['createdAt'] = serverTimestamp();
        record['createdBy'] = by;
      }
      await setDoc(doc(this.firestore, VIDEOS, id), record, { merge: true });
      await this.log(id, updating ? 'updated' : 'saved', by, {
        title: record['title'],
        lineCount: lines.length,
        segmentCount: segs.length,
        eventId: ev?.id ?? null,
        eventName: ev?.name ?? null,
      });
      onProgress(100, 'Done');
      return id;
    });
  }

  /** The video's categories, participants and segment count, from its segments as they are now. */
  private async categoryFields(videoId: string): Promise<Record<string, unknown>> {
    const snap = await getDocs(collection(this.firestore, VIDEOS, videoId, 'segments'));
    const segs = snap.docs.map((d) => d.data() as Segment);
    return { categories: categoriesOf(segs), ...participantFields(segs), segmentCount: segs.length };
  }

  /** The .srt, with who wrote it and when in its Storage metadata too. */
  private writeSrt(path: string, text: string, by: Who | null): Promise<unknown> {
    return uploadString(ref(this.storage, path), text, 'raw', {
      contentType: 'application/x-subrip',
      customMetadata: {
        savedByUid: by?.uid ?? '',
        savedByName: by?.name ?? '',
        savedAt: new Date().toISOString(),
      },
    });
  }

  /** Append to the video's history: what was done, by whom, when. */
  private log(videoId: string, action: string, by: Who | null, details: Record<string, unknown> = {}): Promise<unknown> {
    return setDoc(doc(collection(this.firestore, VIDEOS, videoId, 'history')), {
      action,
      by,
      at: serverTimestamp(),
      ...details,
    });
  }

  /** Events to link a video to, newest first. */
  events(): Promise<EventOption[]> {
    return this.run(async () => {
      const snap = await getDocs(query(collection(this.firestore, EVENTS), orderBy('start_date', 'desc')));
      return snap.docs
        .map((d) => {
          const data = d.data() as Record<string, any>;
          return { id: d.id, name: String(data['name'] ?? '').trim() || d.id, startMs: toMs(data['start_date']) };
        });
    });
  }

  list(): Promise<SavedVideo[]> {
    return this.run(async () => {
      const snap = await getDocs(query(collection(this.firestore, VIDEOS), orderBy('createdAt', 'desc')));
      const videos = snap.docs.map((d) => toVideo(d.id, d.data()));
      // Older videos don't record their categories / speakers: read them from the segments / lines.
      await Promise.all(
        videos.map(async (v) => {
          if (v.categories === null || v.participants === null || v.mainSpeakers === null) {
            const snap = await getDocs(collection(this.firestore, VIDEOS, v.id, 'segments'));
            const segs = snap.docs.map((d) => d.data() as Segment);
            v.categories ??= categoriesOf(segs);
            v.participants ??= participantsOf(segs);
            v.mainSpeakers ??= mainSpeakersOf(segs);
          }
          if (v.speakers === null) {
            const lines = await getDocs(collection(this.firestore, VIDEOS, v.id, 'lines'));
            v.speakers = speakersOf(lines.docs.map((d) => d.data() as SavedLine));
          }
        }),
      );
      return videos;
    });
  }

  get(id: string): Promise<SavedVideo | null> {
    return this.run(async () => {
      const d = await getDoc(doc(this.firestore, VIDEOS, id));
      return d.exists() ? toVideo(d.id, d.data()) : null;
    });
  }

  lines(id: string): Promise<SavedLine[]> {
    return this.run(async () => {
      const snap = await getDocs(query(collection(this.firestore, VIDEOS, id, 'lines'), orderBy('index')));
      return snap.docs.map((d) => ({ ...(d.data() as SavedLine), id: d.id }));
    });
  }

  segments(id: string): Promise<Segment[]> {
    return this.run(async () => {
      const snap = await getDocs(collection(this.firestore, VIDEOS, id, 'segments'));
      return snap.docs
        .map((d) => ({ ...(d.data() as Segment), id: d.id }))
        .sort((a, b) => a.startMs - b.startMs);
    });
  }

  url(path: string): Promise<string> {
    return this.run(() => getDownloadURL(ref(this.storage, path)));
  }

  /**
   * Give `ids` a new speaker, rewrite the .srt from `allLines` (already
   * updated by the caller) and save any segments whose people changed.
   */
  async setSpeaker(
    video: SavedVideo,
    ids: string[],
    speaker: SpeakerRef | null,
    allLines: SavedLine[],
    changedSegments: Segment[],
  ): Promise<void> {
    return this.run(async () => {
      const by = this.who();
      for (let i = 0; i < ids.length; i += BATCH) {
        const b = writeBatch(this.firestore);
        for (const lid of ids.slice(i, i + BATCH)) {
          b.update(doc(this.firestore, VIDEOS, video.id, 'lines', lid), {
            speaker,
            edited: true,
            editedBy: by,
            editedAt: serverTimestamp(),
          });
        }
        if (i === 0) {
          for (const s of changedSegments) b.set(doc(this.firestore, VIDEOS, video.id, 'segments', s.id), segmentData(s, by, video.eventId), { merge: true });
          b.update(doc(this.firestore, VIDEOS, video.id), {
            ...speakerFields(allLines),
            updatedAt: serverTimestamp(),
            updatedBy: by,
            srtSavedAt: serverTimestamp(),
            srtSavedBy: by,
          });
        }
        await b.commit();
      }
      // "Change all" may have renamed people in the categories too.
      if (changedSegments.length) await updateDoc(doc(this.firestore, VIDEOS, video.id), await this.categoryFields(video.id));
      await this.writeSrt(video.srtPath, savedSrt(allLines), by);
      await this.log(video.id, 'speaker changed', by, {
        lineIds: ids.slice(0, 50),
        lineCount: ids.length,
        speaker: speaker ? { key: speaker.key, name: speaker.name } : null,
      });
    });
  }

  /** Save the corrected words of `line` and rewrite the .srt from `allLines` (already updated by the caller). */
  async setText(video: SavedVideo, line: SavedLine, before: string, allLines: SavedLine[]): Promise<void> {
    return this.run(async () => {
      const by = this.who();
      const b = writeBatch(this.firestore);
      b.update(doc(this.firestore, VIDEOS, video.id, 'lines', line.id), {
        text: line.text,
        autoText: line.autoText ?? null,
        editedBy: by,
        editedAt: serverTimestamp(),
      });
      b.update(doc(this.firestore, VIDEOS, video.id), {
        updatedAt: serverTimestamp(),
        updatedBy: by,
        srtSavedAt: serverTimestamp(),
        srtSavedBy: by,
      });
      await b.commit();
      await this.writeSrt(video.srtPath, savedSrt(allLines), by);
      await this.log(video.id, 'text changed', by, { lineIds: [line.id], lineCount: 1, from: before, to: line.text });
    });
  }

  /** Create (no id) or replace a segment; returns its id. */
  saveSegment(video: SavedVideo, seg: Omit<Segment, 'id'> & { id?: string }): Promise<string> {
    return this.run(async () => {
      const by = this.who();
      const r = seg.id
        ? doc(this.firestore, VIDEOS, video.id, 'segments', seg.id)
        : doc(collection(this.firestore, VIDEOS, video.id, 'segments'));
      const data = segmentData({ ...seg, id: r.id }, by, video.eventId);
      if (!seg.id) Object.assign(data, { createdAt: serverTimestamp(), createdBy: by });
      await setDoc(r, data, { merge: true });
      await updateDoc(doc(this.firestore, VIDEOS, video.id), {
        ...(await this.categoryFields(video.id)),
        updatedAt: serverTimestamp(),
        updatedBy: by,
      });
      await this.log(video.id, seg.id ? 'category changed' : 'category added', by, {
        segmentId: r.id,
        category: seg.category,
        lineCount: seg.lineIds.length,
      });
      return r.id;
    });
  }

  deleteSegment(video: SavedVideo, seg: Segment): Promise<void> {
    return this.run(async () => {
      const by = this.who();
      await deleteDoc(doc(this.firestore, VIDEOS, video.id, 'segments', seg.id));
      await updateDoc(doc(this.firestore, VIDEOS, video.id), {
        ...(await this.categoryFields(video.id)),
        updatedAt: serverTimestamp(),
        updatedBy: by,
      });
      await this.log(video.id, 'category removed', by, { segmentId: seg.id, category: seg.category });
    });
  }
}

function segmentData(s: Segment, by: Who | null, eventId: string | null): Record<string, unknown> {
  return {
    category: s.category,
    // The event the video belongs to, so categories can be found by event.
    eventId,
    lineIds: s.lineIds,
    startMs: s.startMs,
    endMs: s.endMs,
    mainSpeakers: s.mainSpeakers,
    participants: s.participants,
    // Flat keys so segments can be queried by person (array-contains).
    mainSpeakerKeys: s.mainSpeakers.map((p) => p.key),
    participantKeys: s.participants.map((p) => p.key),
    updatedAt: serverTimestamp(),
    updatedBy: by,
  };
}

function toMs(v: any): number {
  if (v instanceof Timestamp) return v.toMillis();
  if (v && typeof v.toMillis === 'function') return v.toMillis();
  if (typeof v === 'number') return v;
  const t = typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? 0 : t;
}

/** The video's event fields (all cleared when there is none). */
function eventFields(firestore: Firestore, ev: EventOption | null): Record<string, unknown> {
  return {
    eventId: ev?.id ?? null,
    eventName: ev?.name ?? null,
    // Same shape as the rest of the app's records (`eventref` → the event doc).
    eventref: ev ? doc(firestore, EVENTS, ev.id) : null,
  };
}

function toVideo(id: string, d: Record<string, any>): SavedVideo {
  const at = d['createdAt'];
  const created = at instanceof Timestamp ? at.toMillis() : Date.now();
  return {
    id,
    title: String(d['title'] ?? ''),
    fileName: String(d['fileName'] ?? ''),
    contentType: String(d['contentType'] ?? 'video/mp4'),
    videoPath: String(d['videoPath'] ?? ''),
    srtPath: String(d['srtPath'] ?? ''),
    sizeBytes: Number(d['sizeBytes'] ?? 0),
    durationMs: Number(d['durationMs'] ?? 0),
    language: d['language'] ?? null,
    lineCount: Number(d['lineCount'] ?? 0),
    createdAtMs: created,
    createdBy: d['createdBy'] ?? null,
    updatedAtMs: toMs(d['updatedAt']) || created,
    updatedBy: d['updatedBy'] ?? d['createdBy'] ?? null,
    srtSavedAtMs: toMs(d['srtSavedAt']) || created,
    srtSavedBy: d['srtSavedBy'] ?? d['createdBy'] ?? null,
    eventId: d['eventId'] ?? null,
    eventName: d['eventName'] ?? null,
    categories: Array.isArray(d['categories']) ? d['categories'].map(String) : null,
    speakers: peopleField(d['speakers']),
    participants: peopleField(d['participants']),
    mainSpeakers: peopleField(d['mainSpeakers']),
  };
}

function peopleField(x: unknown): { id: string; name: string }[] | null {
  return Array.isArray(x)
    ? x.map((p: any) => ({ id: String(p?.id ?? ''), name: String(p?.name ?? '') })).filter((p) => p.id)
    : null;
}

/** Who takes part in the video's categories (`participantIds` allows array-contains queries). */
function participantFields(segs: { participants?: SpeakerRef[]; mainSpeakers?: SpeakerRef[] }[]): Record<string, unknown> {
  const participants = participantsOf(segs);
  const mainSpeakers = mainSpeakersOf(segs);
  return {
    participants,
    participantIds: participants.map((p) => p.id),
    mainSpeakers,
    mainSpeakerIds: mainSpeakers.map((p) => p.id),
  };
}

/** Who speaks in the video, for the Saved videos filter (`speakerIds` allows array-contains queries). */
function speakerFields(lines: SavedLine[]): { speakers: { id: string; name: string }[]; speakerIds: string[] } {
  const speakers = speakersOf(lines);
  return { speakers, speakerIds: speakers.map((p) => p.id) };
}
