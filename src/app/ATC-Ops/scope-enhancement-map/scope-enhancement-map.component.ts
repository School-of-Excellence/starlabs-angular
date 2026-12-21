import { CommonModule } from '@angular/common';
import { Component, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Auth } from '@angular/fire/auth';
import {
  collection, deleteField, doc, documentId, Firestore, getDoc, getDocs, query, serverTimestamp, setDoc, where, writeBatch,
} from '@angular/fire/firestore';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatSort, MatSortModule } from '@angular/material/sort';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';

import { firstValueFrom } from 'rxjs';

import { AuthguardService } from '../../authguard.service';
import { AtcFirebaseService } from '../atc-firebase.service';
import {
  Actor, BATCH_LIMIT, CLASS_LABEL, CLASSES, COLLECTION, docToRow, EMPTY_FILTER, EpisodeClass, EpisodeRow,
  episodeMetadata, EpisodeSet, filterRows, productOptions, unresolvedAuthorIds, GROUP_DATE_LABEL, isoDay, lastRxDay, ParsedImport, RowFilter, SET_LABEL,
  safeErrorMessage, UNNAMED_PARTICIPANT,
  SETS, sourceSummaries, SourceSummary, specialistOptions, tileCounts, Tiles, toMs, transcriptFields, TRANSCRIPT_FIELDS, transcriptRemovalFields, untaggedCount, VideoLinkCheck,
  groupVideosByProfile, PARTICIPANT_VIDEOS, ParticipantVideo, toParticipantVideo, videoEventIds,
  EVENT_MARGIN_DAYS, existingLinkKeys, matchSeVideos, prefillQueueEventMap, QueueEventMap, QueueWindow,
  readQueueEventMap, SE_EVENT_MAP_DOC, SeEvent, SeVideoMatch,
  planVideoSync, VideoSource, videoLinksFields, videoStatus, SavedVideoLink, toSavedLink, matchKey, fileKey,
} from './scope-enhancement-map';
import {
  VideoChangeConfirmData, VideoChangeConfirmDialog, VideoConflictData, VideoConflictDialog,
} from './se-video-dialogs';
import { SeEventMapDialog, SeEventMapData } from './se-event-map.dialog';
import { FormsViewDialog, FormsViewData } from './forms-view.dialog';
import { SeTranscriptDialog, SeTranscriptData } from './se-transcript.dialog';
import { EpisodeImportDialog } from './episode-import.dialog';

/**
 * Scope Enhancement ↔ required-author ATC map.
 *
 * Reads ONE precomputed collection, firestore-atc/atc_se_transcript — one doc per ATC episode
 * (written once by the Import button from the reference project's episodes_export.json) — and
 * lets the operator paste the episode's Scope Enhancement transcript into the SAME doc.
 *
 * Two exports share the collection (§12): uP!/LYL (required authors) and LFL (any author).
 * Specialist names missing from the export are looked up in profile_data — only those ids. Each doc's `source` map carries its export's rules for the rules strip.
 *
 * Load = 1 query. Writes happen only on explicit operator actions: import, transcript save.
 *
 * Mapped videos column (read-only, for local validation): every non-deleted `participant videos`
 * doc (default DB, written by /participant_videos_mapping) for the episode's participant, with its
 * recorded date against the first prescription. Loaded after the table renders — `profileid in`
 * batches of 30, then one event-name lookup. Never written from here.
 *
 * SE video match: videos are saved against EVENTS, episodes know a QUEUE. The operator maps
 * queue ↔ event (many-to-many) in a dialog, saved to classify/sequeueeventmap (default DB); a row's
 * SE video = a video on one of its queue's events. Plan: specs/plans/2026-12-04-se-map-queue-event-mapping.md
 *
 * The matched link is SAVED on the episode doc (video_url…, video_source 'auto'). Saving the mapping (or
 * the "out of date" banner's Apply) writes every auto/empty row; manual links (pasted, Use this, Clear link)
 * are only replaced after per-row approval. Every manual change asks for confirmation first.
 *
 * Plan: specs/plans/2026-11-26-scope-enhancement-atc-transcript-map.md (§11, §12)
 */
@Component({
  selector: 'app-scope-enhancement-map',
  standalone: true,
  imports: [
    CommonModule, FormsModule,
    MatTableModule, MatPaginatorModule, MatSortModule,
    MatFormFieldModule, MatInputModule, MatButtonModule, MatIconModule, MatSelectModule,
    MatDialogModule, MatProgressSpinnerModule, MatTooltipModule, MatSnackBarModule,
  ],
  templateUrl: './scope-enhancement-map.component.html',
  styleUrl: './scope-enhancement-map.component.css',
})
export class ScopeEnhancementMapComponent implements OnInit {
  @ViewChild(MatPaginator) set paginatorRef(p: MatPaginator) { if (p) this.dataSource.paginator = p; }
  @ViewChild(MatSort) set sortRef(s: MatSort) { if (s) this.dataSource.sort = s; }

  readonly CLASS_LABEL = CLASS_LABEL;
  readonly classOptions = CLASSES;
  readonly SET_LABEL = SET_LABEL;
  readonly UNNAMED_PARTICIPANT = UNNAMED_PARTICIPANT;
  readonly GROUP_DATE_LABEL = GROUP_DATE_LABEL;
  readonly isoDay = isoDay;
  readonly lastRxDay = lastRxDay;

  // episodes
  loading = false;
  loaded = false;
  loadError: string | null = null;
  importing = false;
  importProgress = 0;
  importTotal = 0;

  rows: EpisodeRow[] = [];
  tiles: Tiles = tileCounts([]);
  filter: RowFilter = { ...EMPTY_FILTER };
  dataSource = new MatTableDataSource<EpisodeRow>([]);
  displayedColumns = ['participant', 'specialist', 'prescription', 'queue', 'forms', 'videos', 'transcript', 'action'];
  queueOptions: Array<{ id: string; name: string }> = [];
  specialistOpts: Array<{ id: string; name: string }> = [];
  productOpts: string[] = [];
  /** author id → name from profile_data, only for authors whose stored name is missing (memory only). */
  private resolvedNames = new Map<string, string>();
  sources: SourceSummary[] = [];
  untagged = 0;

  // participant videos (read-only)
  syncing = false;
  videosLoading = false;
  videosError: string | null = null;
  private videosByProfile = new Map<string, ParticipantVideo[]>();
  private eventNames = new Map<string, string>();
  private videosLoaded = false;

  // queue ↔ event map (classify/sequeueeventmap)
  queueEventMap: QueueEventMap = {};
  mapSaved = false;
  mapLoading = false;
  private queueWindows: QueueWindow[] = [];
  private allEvents: SeEvent[] | null = null;
  private seMatches = new Map<string, SeVideoMatch>();

  private actor: Actor | null = null;

  constructor(
    private firestore: Firestore,
    private atcSvc: AtcFirebaseService,
    private guard: AuthguardService,
    private auth: Auth,
    private dialog: MatDialog,
    private snackbar: MatSnackBar,
  ) {
    this.dataSource.sortingDataAccessor = (r, col) => {
      switch (col) {
        case 'participant': return r.participantName.toLowerCase();
        case 'specialist': return r.specialistNames.join(', ').toLowerCase();
        case 'prescription': return r.rxStart;
        case 'queue': return r.queueName.toLowerCase();
        case 'forms': return r.cls;
        case 'videos': return this.videosFor(r).length;
        case 'transcript': return r.hasTranscript ? r.chars : -1;
        default: return '';
      }
    };
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  // ── load (1 query) ─────────────────────────────────────────────────────────────────────────

  private docs: Array<{ id: string; data: any }> = [];

  async load(): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.loadError = null;
    try {
      const snap = await getDocs(collection(this.atcSvc.atcDb, COLLECTION));
      this.docs = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
      await this.resolveMissingNames();
      this.rebuildRows();
      this.loaded = true;
      void this.loadParticipantVideos().then(() => this.loadQueueEventMap());
    } catch (e: any) {
      this.loadError = safeErrorMessage(e);
      console.error('load failed:', this.loadError);
    } finally {
      this.loading = false;
    }
  }

  /**
   * profile_data names for ONLY the authors whose stored name is missing (the LFL export stored
   * the id). Batched `documentId() in [...]` queries, 30 ids each; failures leave "Unknown specialist".
   */
  private async resolveMissingNames(): Promise<void> {
    const ids = unresolvedAuthorIds(this.docs.map((d) => d.data)).filter((id) => !this.resolvedNames.has(id));
    for (let i = 0; i < ids.length; i += 30) {
      try {
        const s = await getDocs(query(collection(this.firestore, 'profile_data'), where(documentId(), 'in', ids.slice(i, i + 30))));
        s.docs.forEach((p) => { const n = (p.data() as any)?.name; if (typeof n === 'string' && n.trim()) this.resolvedNames.set(p.id, n.trim()); });
      } catch (e) {
        console.error('specialist name lookup failed:', safeErrorMessage(e));
      }
    }
  }

  /** Docs → rows, then the options and rules strip derived from them. */
  private rebuildRows(): void {
    this.rows = this.docs
      .map((d) => docToRow(d.id, d.data, this.resolvedNames))
      .filter((r): r is EpisodeRow => !!r)
      .sort((a, b) => a.rxStart - b.rxStart);
    const qs = new Map<string, string>();
    this.rows.forEach((r) => r.queueId && qs.set(r.queueId, r.queueName || 'Unnamed queue'));
    this.queueOptions = [...qs].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
    this.specialistOpts = specialistOptions(this.rows);
    this.productOpts = productOptions(this.rows);
    this.sources = sourceSummaries(this.rows);
    this.untagged = untaggedCount(this.rows);
    this.recomputeMatches();
    this.applyView();
  }

  // ── participant videos (read-only, after the table) ──────────────────────────────────────────

  private async loadParticipantVideos(): Promise<void> {
    if (this.videosLoading) return;
    this.videosLoading = true;
    this.videosError = null;
    try {
      const pids = [...new Set(this.rows.map((r) => r.profileid).filter(Boolean))];
      const chunks: string[][] = [];
      for (let i = 0; i < pids.length; i += 30) chunks.push(pids.slice(i, i + 30));
      const snaps = await Promise.all(chunks.map((c) => getDocs(query(collection(this.firestore, PARTICIPANT_VIDEOS),
        where('profileid', 'in', c), where('delete', '==', false)))));
      const videos = snaps.flatMap((s) => s.docs.map((d) => toParticipantVideo(d.id, d.data())))
        .filter((v): v is ParticipantVideo => !!v);
      this.videosByProfile = groupVideosByProfile(videos);
      this.videosLoaded = true;
      await this.loadEventNames(videoEventIds(videos));
      this.recomputeMatches();
      this.applyView();
    } catch (e) {
      this.videosError = safeErrorMessage(e);
      console.error('participant videos load failed:', this.videosError);
    } finally {
      this.videosLoading = false;
    }
  }

  /** `event collection` names for ONLY the events the videos point to; a failed chunk shows the id. */
  private async loadEventNames(ids: string[]): Promise<void> {
    const todo = ids.filter((id) => !this.eventNames.has(id));
    for (let i = 0; i < todo.length; i += 30) {
      try {
        const s = await getDocs(query(collection(this.firestore, 'event collection'), where(documentId(), 'in', todo.slice(i, i + 30))));
        s.docs.forEach((e) => { const n = (e.data() as any)?.name; this.eventNames.set(e.id, typeof n === 'string' && n.trim() ? n.trim() : 'Unnamed event'); });
      } catch (e) {
        console.error('event name lookup failed:', safeErrorMessage(e));
      }
    }
  }

  videosFor(r: EpisodeRow): ParticipantVideo[] { return this.videosByProfile.get(r.profileid) ?? []; }

  /** SE match first, then the other videos on mapped events, then the rest (each newest first). */
  orderedVideos(r: EpisodeRow): ParticipantVideo[] {
    const m = this.seMatches.get(r.key);
    const ids = new Set(this.queueEventMap[r.queueId] ?? []);
    const vs = this.videosFor(r);
    const rank = (v: ParticipantVideo) => (m?.all.includes(v) ? 0 : v.eventId && ids.has(v.eventId) ? 1 : 2);
    return [...vs].sort((a, b) => rank(a) - rank(b));
  }
  seMatch(r: EpisodeRow): SeVideoMatch | null { return this.seMatches.get(r.key) ?? null; }
  isSeVideo(r: EpisodeRow, v: ParticipantVideo): boolean { return !!v.eventId && (this.queueEventMap[r.queueId] ?? []).includes(v.eventId); }
  queueMapped(r: EpisodeRow): boolean { return (this.queueEventMap[r.queueId] ?? []).length > 0; }

  // ── queue ↔ event map ─────────────────────────────────────────────────────────────────────

  /** classify/sequeueeventmap + the rows' queue docs; no saved doc → pre-fill from queue creation's links. */
  private async loadQueueEventMap(): Promise<void> {
    this.mapLoading = true;
    try {
      await this.loadQueueWindows();
      const s = await getDoc(doc(this.firestore, SE_EVENT_MAP_DOC.collection, SE_EVENT_MAP_DOC.id));
      const saved = s.exists() ? readQueueEventMap(s.data()) : null;
      this.mapSaved = !!saved;
      this.queueEventMap = saved ?? prefillQueueEventMap(this.queueWindows, await this.loadAllEvents());
      await this.loadEventNames(Object.values(this.queueEventMap).flat());
      this.recomputeMatches();
      this.applyView();
    } catch (e) {
      console.error('queue ↔ event map load failed:', safeErrorMessage(e));
    } finally {
      this.mapLoading = false;
    }
  }

  /** The (few) distinct queues the rows use: window + liveeventid. */
  private async loadQueueWindows(): Promise<void> {
    const ids = [...new Set(this.rows.map((r) => r.queueId).filter(Boolean))];
    const out: QueueWindow[] = [];
    for (let i = 0; i < ids.length; i += 30) {
      const s = await getDocs(query(collection(this.firestore, 'queue generation'), where(documentId(), 'in', ids.slice(i, i + 30))));
      s.docs.forEach((d) => {
        const q: any = d.data();
        out.push({ id: d.id, name: String(q?.queuename ?? ''), start: toMs(q?.queuestartdate), end: toMs(q?.queueenddate),
          liveEventId: typeof q?.liveeventid === 'string' && q.liveeventid ? q.liveeventid : null });
      });
    }
    // a queue doc that no longer exists still gets a column (no window → only "show all" can tick it)
    ids.filter((id) => !out.some((q) => q.id === id)).forEach((id) =>
      out.push({ id, name: this.queueOptions.find((o) => o.id === id)?.name ?? id, start: null, end: null, liveEventId: null }));
    this.queueWindows = out.sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
  }

  /** Every event in `event collection` (one query, cached); names feed the video cells too. */
  private async loadAllEvents(): Promise<SeEvent[]> {
    if (this.allEvents) return this.allEvents;
    const s = await getDocs(collection(this.firestore, 'event collection'));
    this.allEvents = s.docs.map((d) => {
      const e: any = d.data();
      const name = typeof e?.name === 'string' && e.name.trim() ? e.name.trim() : 'Unnamed event';
      this.eventNames.set(d.id, name);
      return { id: d.id, name, start: toMs(e?.start_date),
        mappedQueueIds: Array.isArray(e?.mappedqueue) ? e.mappedqueue.map((r: any) => r?.id).filter((x: any) => typeof x === 'string') : [] };
    });
    return this.allEvents;
  }

  private matchCount(map: QueueEventMap): number {
    return this.rows.filter((r) => matchSeVideos(this.videosFor(r), map[r.queueId]).count > 0).length;
  }

  private recomputeMatches(): void {
    this.seMatches.clear();
    if (!this.videosLoaded) return;
    this.rows.forEach((r) => {
      const m = matchSeVideos(this.videosFor(r), this.queueEventMap[r.queueId]);
      this.seMatches.set(r.key, m);
      r.seVideoMatches = m.count;
      r.videoStatus = videoStatus(r, m.all);
    });
  }

  get outOfDate(): { stale: number; conflict: number } {
    let stale = 0, conflict = 0;
    this.rows.forEach((r) => { if (r.videoStatus === 'stale') stale++; if (r.videoStatus === 'conflict') conflict++; });
    return { stale, conflict };
  }

  // ── saved SE video link: sync + manual changes ───────────────────────────────────────────

  private matches(r: EpisodeRow): ParticipantVideo[] { return this.seMatches.get(r.key)?.all ?? []; }

  videoLabel(v: ParticipantVideo | null): string {
    if (!v) return 'no link';
    const bits = [v.title || 'Untitled video', isoDay(v.recordedDate), this.eventName(v)].filter(Boolean);
    return bits.join(' · ');
  }

  /** One saved link, named after its participant video when known. */
  linkLabel(r: EpisodeRow, l: SavedVideoLink): string {
    const v = l.pvid ? this.videosFor(r).find((x) => x.id === l.pvid) : undefined;
    return v ? this.videoLabel(v) : (l.filename || 'pasted link');
  }

  private listLabel(labels: string[]): string {
    return labels.length ? labels.join(' + ') : 'no link';
  }

  savedLabel(r: EpisodeRow): string {
    const src = r.videoSource ? ` (${r.videoSource})` : '';
    return this.listLabel(r.videoLinks.map((l) => this.linkLabel(r, l))) + src;
  }

  /** Is this participant video one of the row's saved links (same doc or same file)? */
  isSavedVideo(r: EpisodeRow, v: ParticipantVideo): boolean {
    return r.videoLinks.some((l) => (l.pvid && l.pvid === v.id) || fileKey(l.shared) === fileKey(v.url));
  }

  /**
   * Write the current match (every distinct file) to each auto/empty row that is out of date; manual rows
   * whose match changed go to the approval dialog first (Cancel = keep them all). Batched writes.
   */
  async syncVideos(): Promise<void> {
    if (this.syncing || !this.videosLoaded) return;
    const plan = planVideoSync(this.rows, (r) => this.matches(r));
    let approved: string[] = [];
    if (plan.conflicts.length) {
      const byKey = new Map(this.rows.map((r) => [r.key, r]));
      const data: VideoConflictData = { items: plan.conflicts.map((c) => {
        const r = byKey.get(c.key)!;
        return { key: c.key, participant: r.participantName || UNNAMED_PARTICIPANT, manualNow: this.savedLabel(r),
          newMatch: this.listLabel(c.videos.map((v) => this.videoLabel(v))) };
      }) };
      approved = (await firstValueFrom(this.dialog.open(VideoConflictDialog, { data, width: '900px', maxWidth: '96vw', maxHeight: '90vh', autoFocus: false })
        .afterClosed())) ?? [];
    }
    // "Keep manual" is remembered against this match, so the same question isn't asked again
    const kept = plan.conflicts.filter((c) => !approved.includes(c.key));
    const items = [...plan.writes, ...plan.conflicts.filter((c) => approved.includes(c.key))];
    if (!items.length && !kept.length) {
      this.snackbar.open('SE video links are up to date', 'Close', { duration: 3000 });
      return;
    }
    this.syncing = true;
    try {
      const actor = await this.getActor();
      const byKey = new Map(this.rows.map((r) => [r.key, r]));
      const autoFields = (it: { videos: ParticipantVideo[] }, now: unknown) =>
        videoLinksFields(it.videos.map(toSavedLink), it.videos.length ? 'auto' : null, matchKey(it.videos), actor, now);
      const keptFields = (c: { videos: ParticipantVideo[] }, now: unknown) => ({ video_matchkey: matchKey(c.videos), updatedat: now, updatedby: actor });
      const ops = [
        ...items.map((it) => ({ key: it.key, f: (now: unknown) => autoFields(it, now) })),
        ...kept.map((c) => ({ key: c.key, f: (now: unknown) => keptFields(c, now) })),
      ];
      for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
        const batch = writeBatch(this.atcSvc.atcDb);
        ops.slice(i, i + BATCH_LIMIT).forEach((o) => batch.set(doc(this.atcSvc.atcDb, COLLECTION, o.key), o.f(serverTimestamp()), { merge: true }));
        await batch.commit();
      }
      let added = 0, changed = 0, cleared = 0;
      items.forEach((it) => {
        const r = byKey.get(it.key);
        if (!it.videos.length) cleared++; else if (r?.hasVideo) changed++; else added++;
      });
      ops.forEach((o) => this.patchLocal(o.key, o.f(Date.now())));
      this.rebuildRows();
      this.snackbar.open(`SE video links saved — ${added} added · ${changed} changed · ${cleared} cleared`
        + (kept.length ? ` · ${kept.length} manual kept` : ''), 'Close', { duration: 5000 });
    } catch (e) {
      this.snackbar.open(`Saving SE video links failed: ${safeErrorMessage(e)}`, 'Close', { duration: 8000 });
    } finally {
      this.syncing = false;
    }
  }

  private patchLocal(key: string, fields: Record<string, unknown>): void {
    const d = this.docs.find((x) => x.id === key);
    if (d) d.data = { ...d.data, ...fields };
  }

  private async confirmChange(r: EpisodeRow, to: string, manual: boolean): Promise<boolean> {
    const data: VideoChangeConfirmData = { participant: r.participantName || UNNAMED_PARTICIPANT, from: this.savedLabel(r), to, manual };
    return !!(await firstValueFrom(this.dialog.open(VideoChangeConfirmDialog, { data, autoFocus: false }).afterClosed()));
  }

  /** Save `links` on the row (manual ones remember the current match), then refresh the row. */
  private async writeLinks(r: EpisodeRow, links: SavedVideoLink[], source: VideoSource | null, msg: string): Promise<void> {
    try {
      const actor = await this.getActor();
      const key = matchKey(this.matches(r));
      await setDoc(doc(this.atcSvc.atcDb, COLLECTION, r.key), videoLinksFields(links, source, key, actor, serverTimestamp()), { merge: true });
      this.patchLocal(r.key, videoLinksFields(links, source, key, actor, Date.now()));
      this.rebuildRows();
      this.snackbar.open(`${msg} for ${r.participantName || UNNAMED_PARTICIPANT}`, 'Close', { duration: 3000 });
    } catch (e) {
      this.snackbar.open(`Saving the video link failed: ${safeErrorMessage(e)}`, 'Close', { duration: 8000 });
    }
  }

  /** Column: add another of the participant's videos to the saved links — manual. */
  async addVideo(r: EpisodeRow, v: ParticipantVideo): Promise<void> {
    const next = [...r.videoLinks, toSavedLink(v)];
    if (!(await this.confirmChange(r, `${this.listLabel(next.map((l) => this.linkLabel(r, l)))} (manual)`, true))) return;
    await this.writeLinks(r, next, 'manual', 'Video link added (manual)');
  }

  /** Column: drop one saved link (the next moves up when the first is removed) — manual. */
  async removeLink(r: EpisodeRow, index: number): Promise<void> {
    const next = r.videoLinks.filter((_, i) => i !== index);
    if (!(await this.confirmChange(r, `${this.listLabel(next.map((l) => this.linkLabel(r, l)))} (manual)`, true))) return;
    await this.writeLinks(r, next, 'manual', 'Video link removed (manual)');
  }

  /** Column: no video for this episode — manual, so re-mapping won't fill it without approval. */
  async clearVideo(r: EpisodeRow): Promise<void> {
    if (!(await this.confirmChange(r, 'no link (manual)', true))) return;
    await this.writeLinks(r, [], 'manual', 'Video links cleared (manual)');
  }

  /** Column: drop the manual choice and save the current match (or nothing) as auto. */
  async backToAuto(r: EpisodeRow): Promise<void> {
    const m = this.matches(r);
    if (!(await this.confirmChange(r, `${this.listLabel(m.map((v) => this.videoLabel(v)))} (auto)`, false))) return;
    await this.writeLinks(r, m.map(toSavedLink), m.length ? 'auto' : null, 'Video links back to auto');
  }

  async openEventMap(): Promise<void> {
    try {
      this.mapLoading = true;
      if (!this.queueWindows.length) await this.loadQueueWindows();
      const events = await this.loadAllEvents();
      const data: SeEventMapData = {
        queues: this.queueWindows, events, map: this.queueEventMap, existing: existingLinkKeys(this.queueWindows, events),
        prefilled: !this.mapSaved, marginDays: EVENT_MARGIN_DAYS, totalRows: this.rows.length,
        countMatched: (m) => this.matchCount(m),
        save: (m) => this.saveEventMap(m),
      };
      this.dialog.open(SeEventMapDialog, { data, width: '1000px', maxWidth: '96vw', maxHeight: '92vh', autoFocus: false });
    } catch (e) {
      this.snackbar.open(`Couldn't open the event map: ${safeErrorMessage(e)}`, 'Close', { duration: 6000 });
    } finally {
      this.mapLoading = false;
    }
  }

  /** Whole-doc write; queues not on screen keep their saved events. */
  private async saveEventMap(map: QueueEventMap): Promise<void> {
    const next = { ...this.queueEventMap, ...map };
    await setDoc(doc(this.firestore, SE_EVENT_MAP_DOC.collection, SE_EVENT_MAP_DOC.id), {
      queues: next, margindays: EVENT_MARGIN_DAYS, updatedat: serverTimestamp(), updatedby: await this.getActor(),
    });
    this.queueEventMap = next;
    this.mapSaved = true;
    this.recomputeMatches();
    this.applyView();
    // after the dialog closes: save the new matches (manual rows go to the approval dialog)
    setTimeout(() => void this.syncVideos());
  }
  eventName(v: ParticipantVideo): string { return v.eventId ? (this.eventNames.get(v.eventId) ?? v.eventId) : ''; }

  // ── import (one-time, from episodes_export.json) ───────────────────────────────────────────

  openImport(): void {
    const existing = (set: EpisodeSet) => this.rows.filter((r) => r.set === set).length;
    this.dialog.open(EpisodeImportDialog, { width: '620px', autoFocus: false, data: { existing } })
      .afterClosed().subscribe((parsed: ParsedImport | undefined) => { if (parsed?.ok) void this.runImport(parsed); });
  }

  /**
   * Upsert every episode's METADATA in batches (setDoc merge). The metadata never contains a
   * transcript field, so re-importing cannot overwrite a transcript already pasted.
   */
  private async runImport(parsed: ParsedImport): Promise<void> {
    this.importing = true;
    this.importProgress = 0;
    this.importTotal = parsed.episodes.length;
    try {
      for (let i = 0; i < parsed.episodes.length; i += BATCH_LIMIT) {
        const batch = writeBatch(this.atcSvc.atcDb);
        for (const e of parsed.episodes.slice(i, i + BATCH_LIMIT)) {
          batch.set(doc(this.atcSvc.atcDb, COLLECTION, e.anchorAtcId), episodeMetadata(e, parsed.source!, serverTimestamp()), { merge: true });
        }
        await batch.commit();
        this.importProgress = Math.min(i + BATCH_LIMIT, parsed.episodes.length);
      }
      this.snackbar.open(`Imported ${parsed.episodes.length} ${parsed.source!.products.join(' / ')} episodes`, 'Close', { duration: 4000 });
      await this.load();
    } catch (e: any) {
      const msg = safeErrorMessage(e);
      console.error('import failed:', msg);
      this.snackbar.open(`Import failed after ${this.importProgress} episodes: ${msg}`, 'Close', { duration: 8000 });
    } finally {
      this.importing = false;
    }
  }

  // ── view ───────────────────────────────────────────────────────────────────────────────────

  /** Tiles follow the Product filter only (so they read as that product's totals); the table follows every filter. */
  applyView(): void {
    this.tiles = tileCounts(this.filter.product ? this.rows.filter((r) => r.product === this.filter.product) : this.rows);
    this.dataSource.data = filterRows(this.rows, this.filter);
    this.dataSource.paginator?.firstPage();
  }

  /** Tile clicks keep the chosen product; "episodes" clears everything but the product. */
  clearFilters(): void { this.filter = { ...EMPTY_FILTER, product: this.filter.product }; this.applyView(); }
  resetAll(): void { this.filter = { ...EMPTY_FILTER }; this.applyView(); }
  focusClass(cls: EpisodeClass): void { this.filter = { ...EMPTY_FILTER, product: this.filter.product, cls }; this.applyView(); }
  focusTranscript(t: 'yes' | 'no'): void { this.filter = { ...EMPTY_FILTER, product: this.filter.product, transcript: t }; this.applyView(); }

  prescriptionLabel(r: EpisodeRow): string {
    return isoDay(r.rxStart) === isoDay(r.rxEnd) ? isoDay(r.rxStart) : `${isoDay(r.rxStart)} → ${isoDay(r.rxEnd)}`;
  }

  kChars(n: number): string { return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n); }

  // ── dialogs ────────────────────────────────────────────────────────────────────────────────

  /** Reads only this episode's 1–3 form docs, on click. */
  viewForms(r: EpisodeRow): void {
    const data: FormsViewData = {
      row: r,
      loadForm: async (docId) => {
        const s = await getDoc(doc(this.atcSvc.formsDb, 'formsByClient', docId));
        if (!s.exists()) return null;
        const d: any = s.data();
        return { formname: String(d.formname ?? 'Form'), date: toMs(d.date), formarray: Array.isArray(d.formarray) ? d.formarray : [] };
      },
    };
    this.dialog.open(FormsViewDialog, { data, width: '760px', maxHeight: '90vh', autoFocus: false });
  }

  openTranscript(r: EpisodeRow): void {
    const data: SeTranscriptData = {
      row: r,
      load: async () => {
        const s = await getDoc(doc(this.atcSvc.atcDb, COLLECTION, r.key));
        const d: any = s.exists() ? s.data() : null;
        if (!d?.transcript_text && !d?.video_url) return null;   // nothing saved yet
        return {
          text: typeof d.transcript_text === 'string' ? d.transcript_text : '', chars: Number(d.chars ?? 0),
          savedAt: toMs(d.savedat), updatedAt: toMs(d.updatedat),
          updatedBy: d.updatedby?.name ?? d.updatedby?.pid ?? null,
          videoShared: d.video_url_shared ?? null, videoUrl: d.video_url ?? null, videoFileName: d.video_filename ?? null,
        };
      },
      save: (text, video, videoChanged) => this.saveTranscript(r, text, video, videoChanged),
      confirmVideo: (to) => this.confirmChange(r, to, true),
      remove: () => this.removeTranscript(r),
    };
    this.dialog.open(SeTranscriptDialog, { data, width: '760px', maxHeight: '90vh', autoFocus: false });
  }

  /** Merge the transcript into the episode's own doc, then update the row in place. */
  private async saveTranscript(r: EpisodeRow, text: string, video: VideoLinkCheck | null, videoChanged: boolean): Promise<void> {
    const isFirst = !r.hasTranscript && !r.hasVideo;
    // an unchanged link is not re-written, so an auto link stays auto; a changed one becomes manual
    const fields = transcriptFields(text, await this.getActor(), serverTimestamp(), isFirst, video, deleteField(), videoChanged,
      matchKey(this.matches(r)));
    const ref = doc(this.atcSvc.atcDb, COLLECTION, r.key);
    await setDoc(ref, fields, { merge: true });
    // re-read this one doc (the write may have deleted fields) so the row matches what is stored
    const fresh = await getDoc(ref);
    const d = this.docs.find((x) => x.id === r.key);
    if (d && fresh.exists()) d.data = fresh.data();
    this.rebuildRows();
    const what = text.trim() && videoChanged ? 'Transcript and video link' : text.trim() ? 'Transcript' : 'Video link';
    this.snackbar.open(`${what} saved for ${r.participantName || UNNAMED_PARTICIPANT}`, 'Close', { duration: 3000 });
  }

  /** Clear the transcript + video link from the episode doc, then update the row in place. */
  private async removeTranscript(r: EpisodeRow): Promise<void> {
    const fields = transcriptRemovalFields(await this.getActor(), serverTimestamp(), deleteField());
    await setDoc(doc(this.atcSvc.atcDb, COLLECTION, r.key), fields, { merge: true });
    const d = this.docs.find((x) => x.id === r.key);
    if (d) {
      const next = { ...d.data };
      TRANSCRIPT_FIELDS.forEach((k) => delete next[k]);
      d.data = { ...next, updatedat: Date.now() };
    }
    this.rebuildRows();
    this.snackbar.open(`Transcript removed for ${r.participantName || UNNAMED_PARTICIPANT}`, 'Close', { duration: 3000 });
  }

  private async getActor(): Promise<Actor> {
    if (this.actor) return this.actor;
    let uid: string | null = null, pid: string | null = null, name: string | null = null;
    try {
      // the guard's uid is set late on a page refresh — fall back to the Auth handle
      uid = (await this.guard.getuid()) ?? this.auth.currentUser?.uid ?? null;
      if (uid) {
        const s = await getDocs(query(collection(this.firestore, 'profile_data'),
          where('user_ref', '==', doc(this.firestore, 'user_data', uid))));
        pid = s.docs[0]?.id ?? null;
        name = (s.docs[0]?.data() as any)?.name ?? null;
      }
    } catch (e) { console.error('actor lookup failed:', safeErrorMessage(e)); }
    this.actor = { uid, pid, name };
    return this.actor;
  }
}
