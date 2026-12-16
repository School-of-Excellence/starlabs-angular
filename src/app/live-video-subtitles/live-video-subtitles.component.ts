import {
  Component,
  ElementRef,
  EnvironmentInjector,
  NgZone,
  OnDestroy,
  PLATFORM_ID,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Firestore } from '@angular/fire/firestore';

import {
  SpeechSegment,
  markDone,
  nextUndone,
  shapeCaptions,
  trimToVoice,
  voiceFrames,
  VOICE_FRAME_MS,
} from './captions';
import {
  BASIS_LABEL,
  FaceSample,
  MainSpeakerTally,
  PeopleTracker,
  Person,
  Profile,
  SpeakerPick,
  TrackedFace,
  isQuietLine,
  peakLevel,
  pickSpeaker,
} from './speakers';
import type { FaceAnalyser } from './face-analyser';
import { loadProfilesCached } from './profiles';
import { PlaybackDenoise } from './playback-denoise';
import { LiveCameraComponent } from './live-camera.component';
import { LineTextEditorComponent } from './line-text-editor.component';
import { VideoLibraryStore } from './video-library-store';
import {
  DraftSegment,
  EventOption,
  LineDraft,
  PersonCount,
  SpeakerRef,
  categoryLabel,
  correctText,
  filterEvents,
  profileSpeaker,
  resolveDraftSpeakers,
  renameAll,
  savedSrt,
  toSavedLines,
  resolveLiveKey,
  onPicture,
  toggleSelection,
  unknownSpeaker,
  missingRanges,
} from './video-library';
import { CategoryChoice, CategoryDialogComponent } from './category-dialog.component';
import { SpeakerChoice, SpeakerPickerComponent } from './speaker-picker.component';
import {
  ProjectRecord,
  ProjectSpeaker,
  ProjectStore,
  ProjectSummary,
  projectFileName,
  safeFolderName,
  sameFile,
  srtFileName,
  toProjectFile,
} from './project-store';

type ProjectState = 'opening' | 'missing' | 'needs-permission' | 'no-handle' | 'folder-missing';

/** A line given "no speaker" by hand. */
const NO_SPEAKER = 'none';

interface PlanLine {
  /** Live key of the speaker after corrections (null = none). */
  key: string | null;
  /** What face matching said. */
  autoKey: string | null;
  edited: boolean;
}

/** A line whose speaker was decided before (restored project / names turned off). */
interface FrozenLine {
  /** Live key (`prof:` / `ref:`), null = no speaker. */
  key: string | null;
  /** What face matching said. */
  auto: SpeakerRef | null;
  edited: boolean;
}

interface SpeakerPlan {
  lines: PlanLine[];
  byKey: Map<string, SpeakerRef>;
  autoRefs: Map<string, SpeakerRef>;
}

/** Lines marked with a category before the video is saved. */
interface LineMark {
  id: number;
  lines: SpeechSegment[];
  choice: CategoryChoice;
}

/** Whisper always encodes 30 s, so 30 s chunks are the cheapest. */
const CHUNK_MS = 30000;
/** Chunk ends are moved to the quietest point in this last stretch. */
const CUT_SEARCH_MS = 8000;
/** Pause the video when captions are less than this far ahead… */
const MIN_LEAD_MS = 500;
/** …and resume it once they are this far ahead (or done to the end). */
const RESUME_LEAD_MS = 8000;
/**
 * Speech stops this far ahead of the playhead and waits for it, instead of
 * transcribing the whole video at full GPU load (as on mobile).
 */
const SPEECH_LEAD_MS = 60000;
/** Keep a caption up through short gaps so it doesn't flash on and off. */
const CAPTION_HOLD_MS = 700;

// Faces (names on).
/** One analysed frame every… (lip movement compares back-to-back frames). */
const FACE_STEP_MS = 800;
/** Frames analysed per pass before re-checking the playhead. */
const FACE_BURST_MS = 3000;
/** How far ahead of the playhead faces may run… */
const FACE_LEAD_MS = 20000;
/** …and at most this far past the transcribed speech. */
const FACE_OVER_SPEECH_MS = 4000;
/**
 * Multi-camera: frames sampled through the whole video on load, so who it
 * follows is known from the first line (audience shots can fill the opening
 * minute).
 */
const MAIN_SCAN_FRAMES = 20;
/** A caption's speaker may be decided from the first part of the line… */
const DECIDE_AFTER_MS = 1500;
/** …and if faces haven't reached even that by this far in, it's "Unknown". */
const GIVE_UP_AFTER_MS = 2500;

const PREF_LANGUAGE = 'lvs-language';
const PREF_ACCURACY = 'lvs-high-accuracy';
/**
 * Live camera has its own accuracy setting, OFF by default: live captions
 * come from Moonshine base (0.4 s per phrase at ~5% GPU on a MacBook, as
 * accurate as Whisper small) and the downloaded subtitles from one turbo pass
 * after recording. On = turbo live too (~7–9 s behind, ~80% GPU).
 */
// (v2: the default changed from turbo to Moonshine — older saved values are ignored.)
const PREF_LIVE_ACCURACY = 'lvs-live-high-accuracy-v2';
const PREF_NAMES = 'lvs-names';
const PREF_DENOISE = 'lvs-remove-noise';

interface LanguageOption {
  code: string | null;
  label: string;
}

interface CaptionView {
  text: string;
  /** Null = words only (names off, or the name is still being worked out). */
  name: string | null;
  recognised: boolean;
}

interface SpeakerBox {
  left: number;
  top: number;
  width: number;
  height: number;
  name: string;
  recognised: boolean;
}

/**
 * Upload a video and play it with subtitles worked out live in the browser
 * (Whisper on WebGPU, in a Web Worker) and, when names are on, who said each
 * line (faces + lip movement, matched to profiles). Nothing is uploaded or
 * saved.
 */
@Component({
  selector: 'app-live-video-subtitles',
  standalone: true,
  imports: [FormsModule, LiveCameraComponent, RouterLink, CategoryDialogComponent, SpeakerPickerComponent, LineTextEditorComponent],
  templateUrl: './live-video-subtitles.component.html',
  styleUrls: ['./live-video-subtitles.component.css', './video-library.css'],
})
export class LiveVideoSubtitlesComponent implements OnDestroy {
  private readonly zone = inject(NgZone);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly firestore = inject(Firestore);
  private readonly injector = inject(EnvironmentInjector);
  private readonly library = inject(VideoLibraryStore);
  private readonly router = inject(Router);

  @ViewChild('video') private videoRef?: ElementRef<HTMLVideoElement>;
  /** A new <video> element (new file) is re-routed through noise removal. */
  @ViewChild('video') private set videoEl(el: ElementRef<HTMLVideoElement> | undefined) {
    if (el) this.denoise.elementChanged(el.nativeElement, this.removeNoise()).catch((e) => this.denoiseFailed(e));
  }
  @ViewChild('lines') private linesRef?: ElementRef<HTMLElement>;
  @ViewChild('stage') private stageRef?: ElementRef<HTMLElement>;
  /** The transcript is kept as tall as the video (desktop layout). */
  @ViewChild('player') private set playerEl(el: ElementRef<HTMLElement> | undefined) {
    this.playerObserver?.disconnect();
    if (!el || typeof ResizeObserver === 'undefined') return;
    this.playerObserver = new ResizeObserver(([e]) =>
      this.zone.run(() => this.playerHeight.set(Math.round(e.contentRect.height))),
    );
    this.playerObserver.observe(el.nativeElement);
  }
  private playerObserver?: ResizeObserver;

  readonly languages: LanguageOption[] = [
    { code: 'en', label: 'English' },
    { code: null, label: 'Auto-detect' },
    { code: 'hi', label: 'Hindi' },
    { code: 'ta', label: 'Tamil' },
    { code: 'te', label: 'Telugu' },
    { code: 'kn', label: 'Kannada' },
    { code: 'ml', label: 'Malayalam' },
    { code: 'mr', label: 'Marathi' },
    { code: 'bn', label: 'Bengali' },
    { code: 'gu', label: 'Gujarati' },
    { code: 'pa', label: 'Punjabi' },
    { code: 'ur', label: 'Urdu' },
  ];

  // ── UI state ──────────────────────────────────────────────────────────
  /** Where the picture and sound come from: an uploaded file or the camera. */
  readonly mode = signal<'upload' | 'camera'>('upload');
  readonly videoUrl = signal<string | null>(null);
  readonly fileName = signal('');
  readonly status = signal('');
  readonly error = signal('');
  readonly decoding = signal(false);
  readonly modelReady = signal(false);
  readonly modelLabel = signal('');
  readonly device = signal('');
  readonly loadPct = signal<number | null>(null);
  readonly buffering = signal(false);
  readonly captions = signal<SpeechSegment[]>([]);
  readonly positionMs = signal(0);
  readonly durationMs = signal(0);
  readonly doneMs = signal(0);
  readonly speed = signal<number | null>(null);
  readonly showDiagnostics = signal(false);
  /** Transcript keeps the current line in view (off once the viewer scrolls). */
  readonly follow = signal(true);
  readonly dragOver = signal(false);
  readonly fullscreen = signal(false);
  private readonly playerHeight = signal(0);
  private readonly wide = signal(true);
  // Names.
  readonly namesOn = signal(false);
  /** Viewer hears background noise removed (Whisper always gets the original). */
  readonly removeNoise = signal(false);
  private readonly denoise = new PlaybackDenoise();
  readonly facesStatus = signal('');
  readonly faceDevice = signal('');
  readonly faceDoneMs = signal(0);
  readonly profileCount = signal<number | null>(null);
  readonly caption = signal<CaptionView | null>(null);
  readonly speakerBox = signal<SpeakerBox | null>(null);
  readonly captionBasis = signal('');
  readonly faceTimingText = signal('');
  /** Bumped when face results change, so transcript names refresh. */
  readonly faceVersion = signal(0);
  // Saving to the video library.
  private file: File | null = null;
  readonly saveOpen = signal(false);
  readonly saving = signal(false);
  readonly savePct = signal(0);
  readonly saveStage = signal('');
  readonly saveError = signal('');
  saveTitle = '';
  // Categories marked while processing (saved with the video).
  readonly marks = signal<LineMark[]>([]);
  readonly selectedKeys = signal<ReadonlySet<string>>(new Set());
  private selAnchor: string | null = null;
  private markSeq = 0;
  readonly markOpen = signal(false);
  readonly markEditing = signal<LineMark | null>(null);
  readonly markLines = signal<SpeechSegment[]>([]);
  readonly markPeople = signal<PersonCount[]>([]);
  // Speaker corrections while processing (saved with the video).
  /** Line → live key it was given, or NO_SPEAKER. */
  readonly lineFix = signal<ReadonlyMap<SpeechSegment, string>>(new Map());
  /** Live key → live key they really are (a tracker person covers their later lines too). */
  readonly renames = signal<ReadonlyMap<string, string>>(new Map());
  /** Lines decided before (restored, or names turned off and on). */
  readonly frozen = signal<ReadonlyMap<SpeechSegment, FrozenLine>>(new Map());
  /** Speakers that aren't tracker people: `prof:<id>` (picked / restored), `ref:<key>` (restored). */
  private readonly knownRefs = new Map<string, SpeakerRef>();
  /** New "Unknown n" numbers start after the restored ones. */
  private unknownBase = 0;

  // Project (kept in this browser; see project-store.ts).
  readonly project = signal<ProjectRecord | null>(null);
  readonly projects = signal<ProjectSummary[]>([]);
  /** Why a listed project couldn't open. */
  readonly projectState = signal<Record<string, ProjectState>>({});
  readonly videoMissing = signal(false);
  readonly canRemember = ProjectStore.canRemember();
  readonly canUseFolders = ProjectStore.canUseFolders();
  /** New project dialog (also used to move an old browser-only project into a folder: `forId`). */
  readonly newDlg = signal<{ name: string; file: File | null; handle: any | null; dir: any | null; forId?: string } | null>(null);
  // Editor chrome.
  readonly settingsOpen = signal(false);
  readonly panelTab = signal<'transcript' | 'categories'>('transcript');
  /** Autosave state shown in the toolbar. */
  readonly saveState = signal<'saved' | 'saving' | 'error'>('saved');
  readonly folderBusy = signal(false);
  readonly copyPct = signal<number | null>(null);
  readonly folderError = signal('');
  /** Folder writes run one after another. */
  private folderWrites: Promise<unknown> = Promise.resolve();
  private pendingSeekMs: number | null = null;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private readonly posBucket = computed(() => Math.floor(this.positionMs() / 5000));
  // Update dialog: optional event.
  readonly events = signal<EventOption[] | null>(null);
  readonly eventsError = signal('');
  readonly eventQuery = signal('');
  readonly saveEvent = signal<EventOption | null>(null);
  readonly eventResults = computed(() => filterEvents(this.events() ?? [], this.eventQuery()));
  readonly savedNotice = signal('');
  private lastLanguage: string | null = null;
  private lastHighAccuracy = true;
  readonly pickLine = signal<SpeechSegment | null>(null);
  /** The line whose words are being corrected. */
  readonly editLine = signal<SpeechSegment | null>(null);

  language: string | null = 'en';
  highAccuracy = true;
  liveHighAccuracy = false;

  readonly current = computed(() => this.lineAt(this.positionMs(), this.captions()));
  readonly coveragePct = computed(() => {
    const d = this.durationMs();
    return d ? Math.min(100, (this.doneMs() / d) * 100) : 0;
  });
  /** Transcript height: the video's on wide screens; CSS decides otherwise. */
  readonly transcriptHeight = computed(() =>
    !this.fullscreen() && this.wide() && this.playerHeight() > 0 ? Math.max(360, this.playerHeight()) : null,
  );
  readonly faceCoveragePct = computed(() => {
    const d = this.durationMs();
    return d ? Math.min(100, (this.faceDoneMs() / d) * 100) : 0;
  });
  /** Subtitles reach the end of the video, so it can be saved. */
  /** Parts of the video with no subtitles yet (skipped or not reached). */
  readonly missing = computed(() => {
    this.doneMs();
    const total = this.durationMs();
    return total ? missingRanges(this.done, total) : [];
  });
  /** Parts not analysed for faces yet (names on only). */
  readonly faceMissing = computed(() => {
    this.faceDoneMs();
    const total = this.durationMs();
    return total && this.namesOn() ? missingRanges(this.faceDone, total) : [];
  });
  readonly canSave = computed(
    () => this.durationMs() > 0 && this.missing().length === 0 && this.faceMissing().length === 0,
  );
  /** "Fill missing parts": transcribe every gap in the background, without playing. */
  readonly filling = signal(false);
  readonly missingOpen = signal(false);

  // ── Speech state ──────────────────────────────────────────────────────
  private worker?: Worker;
  private pcm: Float32Array | null = null;
  private done: [number, number][] = [];
  private busy = false;
  /** Bumped on new file / language / model: stale results are dropped. */
  private generation = 0;
  private nextId = 1;
  private pending = new Map<number, { gen: number; startMs: number; endMs: number }>();
  private autoPaused = false;
  /** Play was pressed while the face models were loading: start when they're ready. */
  readonly playWanted = signal(false);
  /** Names are on and the face models aren't ready yet: no playing until they are. */
  readonly facesLoading = computed(() => this.namesOn() && this.facesStatus() !== '');
  private tick?: ReturnType<typeof setInterval>;
  private audioMsDone = 0;
  private workMsDone = 0;
  private loadFiles = new Map<string, { loaded: number; total: number }>();

  // ── Face state (names on) ─────────────────────────────────────────────
  private analyser: FaceAnalyser | null = null;
  private tracker: PeopleTracker | null = null;
  /** Split-screen multi-camera video only. */
  private mainTally: MainSpeakerTally | null = null;
  /** Voice level per line (multi-camera). */
  private lineLevels = new Map<SpeechSegment, number>();
  private faceGen = 0;
  /** Analysed frames: time → faces, plus the times kept sorted. */
  private faces = new Map<number, TrackedFace[]>();
  private faceTimes: number[] = [];
  private faceDone: [number, number][] = [];
  /** Speaker per line, decided ONCE so the name never changes on screen. */
  private speakerCache = new Map<SpeechSegment, SpeakerPick>();
  /** Lines shown before their faces were analysed stay "Unknown" on screen. */
  private shownUnknown = new Set<SpeechSegment>();

  constructor() {
    if (!this.isBrowser) return;
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    const mq = window.matchMedia('(min-width: 901px)');
    this.wide.set(mq.matches);
    mq.addEventListener('change', (e) => this.zone.run(() => this.wide.set(e.matches)));
    this.language = this.pref(PREF_LANGUAGE, 'en') || null;
    this.highAccuracy = this.pref(PREF_ACCURACY, '1') === '1';
    this.liveHighAccuracy = this.pref(PREF_LIVE_ACCURACY, '0') === '1';
    this.namesOn.set(this.pref(PREF_NAMES, '0') === '1');
    this.removeNoise.set(this.pref(PREF_DENOISE, '0') === '1');
    this.lastLanguage = this.language;
    this.lastHighAccuracy = this.highAccuracy;
    // Autosave the open project (at most every 2 s; position every 5 s).
    effect(() => {
      if (!this.project()) return;
      this.captions();
      this.plan();
      this.marks();
      this.doneMs();
      this.posBucket();
      untracked(() => this.scheduleSave());
    });
    window.addEventListener('pagehide', this.onPageHide);
    this.loadProjects();
  }

  // ── Mode ──────────────────────────────────────────────────────────────

  setMode(m: 'upload' | 'camera'): void {
    if (m === this.mode()) return;
    if (m === 'camera') this.leaveUpload();
    this.mode.set(m);
  }

  /** A camera recording to watch with subtitles: open it like an upload. */
  onReplay(file: File): void {
    this.mode.set('upload');
    setTimeout(() => this.newProject(file, null));
  }

  /**
   * Going to the camera: drop the uploaded video and free its speech model
   * (the camera loads its own; two copies would sit in GPU memory).
   */
  private leaveUpload(): void {
    this.saveNow();
    this.project.set(null);
    this.reset();
    if (this.tick) clearInterval(this.tick);
    this.tick = undefined;
    this.worker?.terminate();
    this.worker = undefined;
    this.modelReady.set(false);
    this.loadPct.set(null);
    this.status.set('');
  }

  // ── Upload ────────────────────────────────────────────────────────────

  onFile(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.newProject(file, null);
  }

  /** Browse: the system picker (remembers where the file is) where available. */
  async browse(ev: Event): Promise<void> {
    if (!this.canRemember) return; // the <input type=file> inside opens instead
    ev.preventDefault();
    try {
      const picked = await ProjectStore.pick();
      if (picked) await this.newProject(picked.file, picked.handle);
    } catch (e: any) {
      this.error.set(`Couldn't open that file (${e?.message ?? e}).`);
    }
  }

  onDrop(ev: DragEvent): void {
    ev.preventDefault();
    this.dragOver.set(false);
    const file = ev.dataTransfer?.files?.[0];
    // Ask for the handle now: the drop's items are gone after this event.
    const handle = ProjectStore.fromDrop(ev.dataTransfer?.items?.[0]);
    if (file && file.type.startsWith('video/')) handle.then((h) => this.newProject(file, h));
    else if (file) this.error.set('That file is not a video. Try an MP4 or WebM.');
  }

  // ── Projects ──────────────────────────────────────────────────────────

  async loadProjects(): Promise<void> {
    if (!this.isBrowser) return;
    try {
      const list = await ProjectStore.list();
      this.projects.set(list);
      // Already allowed (this visit, or "allow on every visit"): check things are still there.
      for (const p of list) {
        if (p.folder) {
          const acc = await ProjectStore.folderAccess(p.folder, false);
          if (acc === 'missing') this.setProjectState(p.id, 'folder-missing');
          else if (acc === 'ok' && !(await ProjectStore.videoIn(p.folder, p.file.name))) this.setProjectState(p.id, 'missing');
        } else if (p.handle) {
          const r = await ProjectStore.open(p.handle, false);
          if (r.state === 'missing') this.setProjectState(p.id, 'missing');
        }
      }
    } catch (e: any) {
      this.error.set(`Couldn't read your projects (${e?.message ?? e}).`);
    }
  }

  private setProjectState(id: string, st: ProjectState | null): void {
    const next = { ...this.projectState() };
    if (st) next[id] = st;
    else delete next[id];
    this.projectState.set(next);
  }

  /** "New project" (empty dialog). */
  startNewProject(): void {
    this.folderError.set('');
    this.copyPct.set(null);
    this.newDlg.set({ name: '', file: null, handle: null, dir: null });
  }

  /** A video dropped / handed over: the New project dialog with it filled in. */
  private async newProject(file: File, handle: any | null): Promise<void> {
    this.saveNow();
    this.folderError.set('');
    this.copyPct.set(null);
    this.newDlg.set({ name: baseName(file.name), file, handle, dir: null });
  }

  async pickDlgVideo(): Promise<void> {
    const d = this.newDlg();
    if (!d || this.folderBusy()) return;
    try {
      const picked = await ProjectStore.pick();
      if (picked) {
        // Name follows the video until the user types their own.
        const name = !d.name.trim() || (d.file && d.name === baseName(d.file.name)) ? baseName(picked.file.name) : d.name;
        this.newDlg.set({ ...d, name, file: picked.file, handle: picked.handle });
      }
    } catch (e: any) {
      this.folderError.set(`Couldn't open that file (${e?.message ?? e}).`);
    }
  }

  async pickDlgFolder(): Promise<void> {
    const d = this.newDlg();
    if (!d || this.folderBusy()) return;
    try {
      const dir = await ProjectStore.pickFolder(d.handle);
      if (dir) this.newDlg.set({ ...d, dir });
    } catch (e: any) {
      this.folderError.set(`Couldn't open that folder (${e?.message ?? e}).`);
    }
  }

  setDlgName(name: string): void {
    const d = this.newDlg();
    if (d) this.newDlg.set({ ...d, name });
  }

  /** The folder the project will get, inside the chosen location. */
  dlgFolderName(): string {
    return safeFolderName(this.newDlg()?.name ?? '');
  }

  cancelNewDlg(): void {
    if (!this.folderBusy()) this.newDlg.set(null);
  }

  /** New project dialog → create (the video is copied into the folder if it isn't there). */
  async createFromDialog(): Promise<void> {
    const ask = this.newDlg();
    if (!ask || !ask.file || !ask.dir || this.folderBusy()) return;
    this.folderError.set('');
    const sub = safeFolderName(ask.name);
    if (!sub) return void this.folderError.set('Give the project a name.');
    this.folderBusy.set(true);
    try {
      // The project gets its own folder, named after it, inside the chosen location.
      let dir: any = null;
      try {
        dir = await ask.dir.getDirectoryHandle(sub);
      } catch {
        dir = null;
      }
      if (dir) {
        const there = await ProjectStore.readProject(dir, projectFileName(ask.file.name));
        if (!there) {
          return void this.folderError.set(`“${ask.dir.name}” already has a folder named “${sub}”. Choose another project name.`);
        }
      } else {
        dir = await ask.dir.getDirectoryHandle(sub, { create: true });
      }
      const video = await this.videoIntoFolder(dir, ask.file, ask.handle);
      if (!video) return;
      if (ask.forId) {
        // A browser-only project moving into a folder.
        const rec = await ProjectStore.get(ask.forId);
        if (!rec) return;
        const moved: ProjectRecord = { ...rec, name: ask.name.trim(), handle: null, folder: dir, projectFile: projectFileName(video.name) };
        await ProjectStore.writeText(dir, moved.projectFile!, toProjectFile(moved));
        await ProjectStore.put(moved);
        this.newDlg.set(null);
        this.setProjectState(rec.id, null);
        return void this.loadProjects();
      }
      const existing = await ProjectStore.readProject(dir, projectFileName(video.name));
      this.newDlg.set(null);
      if (existing) {
        // This folder already has this video's project: carry on with it.
        await ProjectStore.put({ ...((await ProjectStore.get(existing.id)) ?? {}), ...existing, handle: null, folder: dir, projectFile: projectFileName(video.name) });
        return void this.openProject(existing.id);
      }
      await this.createProject(video, null, dir, ask.name.trim());
    } catch (e: any) {
      this.folderError.set(`Couldn't set up the project folder (${e?.message ?? e}).`);
    } finally {
      this.folderBusy.set(false);
      this.copyPct.set(null);
    }
  }

  /**
   * The video inside `dir`: already there (same file), or copied in. Null if
   * the viewer didn't want a different file of the same name replaced.
   */
  private async videoIntoFolder(dir: any, file: File, handle: any | null): Promise<File | null> {
    if (await ProjectStore.contains(dir, handle)) return file;
    const there = await ProjectStore.videoIn(dir, file.name);
    if (there && there.size === file.size) return there;
    if (there && !confirm(`The folder already has a different "${file.name}". Replace it with the one you chose?`)) return null;
    this.copyPct.set(0);
    await ProjectStore.copyInto(dir, file, (pct) => this.zone.run(() => this.copyPct.set(pct)));
    return ProjectStore.videoIn(dir, file.name);
  }

  private async createProject(file: File, handle: any | null, dir: any | null, name?: string): Promise<void> {
    const now = Date.now();
    const rec: ProjectRecord = {
      id: crypto.randomUUID(),
      name: name || baseName(file.name),
      createdAtMs: now,
      updatedAtMs: now,
      file: { name: file.name, size: file.size, lastModified: file.lastModified, type: file.type },
      handle: dir ? null : handle,
      folder: dir,
      projectFile: dir ? projectFileName(file.name) : null,
      settings: { language: this.language, highAccuracy: this.highAccuracy, namesOn: this.namesOn() },
      durationMs: 0,
      positionMs: 0,
      captions: [],
      done: [],
      speakers: [],
      marks: [],
      saved: null,
    };
    try {
      if (dir) await ProjectStore.writeText(dir, rec.projectFile!, toProjectFile(rec));
      await ProjectStore.put(rec);
    } catch (e: any) {
      this.error.set(`Couldn't save the project (${e?.message ?? e}) — your work may not be kept.`);
    }
    await this.loadFile(file, rec, false);
  }

  /** "Open project folder": a folder copied from elsewhere, or one this browser forgot. */
  async openFolder(): Promise<void> {
    let dir: any;
    try {
      dir = await ProjectStore.pickFolder();
    } catch (e: any) {
      return void this.error.set(`Couldn't open that folder (${e?.message ?? e}).`);
    }
    if (!dir) return;
    try {
      const found = await ProjectStore.projectsIn(dir);
      if (!found.length) {
        return void this.error.set(
          `There's no project in "${dir.name}". A project folder holds the video and its ".lvs.json" project file.`,
        );
      }
      for (const f of found) {
        const known = await ProjectStore.get(f.project.id);
        const newest = known && known.updatedAtMs > f.project.updatedAtMs ? known : { ...known, ...f.project };
        await ProjectStore.put({ ...(newest as ProjectRecord), handle: null, folder: dir, projectFile: f.name });
        this.setProjectState(f.project.id, null);
      }
      if (found.length === 1) return void this.openProject(found[0].project.id);
      this.loadProjects();
    } catch (e: any) {
      this.error.set(`Couldn't read that folder (${e?.message ?? e}).`);
    }
  }

  /** Open a listed project (asks to allow access to its folder / video when needed). */
  async openProject(id: string): Promise<void> {
    const rec = await ProjectStore.get(id);
    if (!rec) return void this.loadProjects();
    this.setProjectState(id, 'opening');
    try {
      if (rec.folder) {
        const acc = await ProjectStore.folderAccess(rec.folder, true);
        if (acc !== 'ok') return this.setProjectState(id, acc === 'missing' ? 'folder-missing' : 'needs-permission');
        const inFolder = await ProjectStore.readProject(rec.folder, rec.projectFile!);
        if (!inFolder) return this.setProjectState(id, 'folder-missing');
        // The folder is the project; this browser's copy only wins if it's newer (a save that didn't reach the folder).
        const latest: ProjectRecord = inFolder.updatedAtMs >= rec.updatedAtMs ? { ...rec, ...inFolder } : rec;
        const video = await ProjectStore.videoIn(rec.folder, latest.file.name);
        if (!video) return this.setProjectState(id, 'missing');
        this.setProjectState(id, null);
        return void (await this.startFromRecord(latest, video));
      }
      const r = await ProjectStore.open(rec.handle, true);
      if (r.state !== 'ok') return this.setProjectState(id, r.state);
      this.setProjectState(id, null);
      await this.startFromRecord(rec, r.file);
    } catch (e: any) {
      this.setProjectState(id, null);
      this.error.set(`Couldn't open the project (${e?.message ?? e}).`);
    }
  }

  /** The project's folder was moved / renamed: find it again. */
  async findFolder(id: string): Promise<void> {
    const rec = await ProjectStore.get(id);
    if (!rec) return;
    let dir: any;
    try {
      dir = await ProjectStore.pickFolder();
    } catch (e: any) {
      return void this.error.set(`Couldn't open that folder (${e?.message ?? e}).`);
    }
    if (!dir) return;
    const match = (await ProjectStore.projectsIn(dir)).find((f) => f.project.id === id);
    if (!match) {
      return void this.error.set(`"${dir.name}" doesn't hold this project (looking for "${rec.projectFile ?? projectFileName(rec.file.name)}").`);
    }
    await ProjectStore.put({ ...rec, folder: dir, projectFile: match.name });
    this.setProjectState(id, null);
    await this.openProject(id);
  }

  /** The project's video was moved / renamed: point it at the file again. */
  async locateProject(id: string): Promise<void> {
    this.saveNow();
    await this.folderWrites;
    const rec = await ProjectStore.get(id);
    if (!rec) return;
    let picked: { file: File; handle: any | null } | null;
    try {
      picked = this.canRemember ? await ProjectStore.pick() : await pickWithInput();
    } catch (e: any) {
      return void this.error.set(`Couldn't open that file (${e?.message ?? e}).`);
    }
    if (!picked) return;
    const match = sameFile(rec.file, picked.file);
    if (
      match !== 'same' &&
      !confirm(
        match === 'other'
          ? `This project's video was "${rec.file.name}", but you picked "${picked.file.name}". Use it anyway? The subtitles only fit the same video.`
          : `"${picked.file.name}" has changed since this project was made (different size). Use it anyway?`,
      )
    ) {
      return;
    }
    let file = picked.file;
    if (rec.folder) {
      // Folder projects keep the video in the folder: copy it in if it isn't.
      this.setProjectState(id, 'opening');
      try {
        if ((await ProjectStore.folderAccess(rec.folder, true)) !== 'ok') return this.setProjectState(id, 'folder-missing');
        const inFolder = await this.videoIntoFolder(rec.folder, picked.file, picked.handle);
        if (!inFolder) return this.setProjectState(id, 'missing');
        file = inFolder;
        const newName = projectFileName(file.name);
        if (rec.projectFile && rec.projectFile !== newName) await ProjectStore.removeFile(rec.folder, rec.projectFile);
        rec.projectFile = newName;
      } catch (e: any) {
        this.setProjectState(id, 'missing');
        return void this.error.set(`Couldn't put the video in the project folder (${e?.message ?? e}).`);
      } finally {
        this.copyPct.set(null);
      }
    } else {
      rec.handle = picked.handle;
    }
    rec.file = { name: file.name, size: file.size, lastModified: file.lastModified, type: file.type };
    if (rec.folder) await ProjectStore.writeText(rec.folder, rec.projectFile!, toProjectFile(rec));
    await ProjectStore.put(rec);
    this.setProjectState(id, null);
    await this.startFromRecord(rec, file);
  }

  /** A browser-only project → a project folder. */
  async moveToFolder(id: string): Promise<void> {
    const rec = await ProjectStore.get(id);
    if (!rec) return;
    let got: { file: File; handle: any | null } | null = null;
    const r = await ProjectStore.open(rec.handle, true);
    if (r.state === 'ok') got = { file: r.file, handle: rec.handle };
    else got = this.canRemember ? await ProjectStore.pick().catch(() => null) : await pickWithInput();
    if (!got) return;
    this.folderError.set('');
    this.newDlg.set({ ...got, name: rec.name, dir: null, forId: id });
  }

  async deleteProject(p: ProjectSummary): Promise<void> {
    if (p.folder) {
      if (!confirm(`Remove "${p.name}" from this list? Its folder "${p.folder.name}" and the files in it stay where they are — use "Open project folder" to bring it back.`)) return;
    } else {
      const saved = p.saved ? ` The saved copy "${p.saved.title}" stays in Saved videos.` : ' It was never saved to Saved videos.';
      if (!confirm(`Delete the project "${p.name}" from this browser? The work done on it here is lost.${saved} The video file isn't touched.`)) return;
    }
    await ProjectStore.delete(p.id);
    this.setProjectState(p.id, null);
    this.loadProjects();
  }

  /** Back to the list of projects (the work is kept). */
  closeProject(): void {
    this.saveNow();
    this.project.set(null);
    this.reset();
    this.file = null;
    this.fileName.set('');
    this.savedNotice.set('');
    this.loadProjects();
  }

  private async startFromRecord(rec: ProjectRecord, file: File): Promise<void> {
    this.saveNow();
    this.project.set(null);
    const st = rec.settings;
    if (st.language !== this.language || st.highAccuracy !== this.highAccuracy) {
      this.language = st.language;
      this.highAccuracy = st.highAccuracy;
      this.lastLanguage = st.language;
      this.lastHighAccuracy = st.highAccuracy;
      if (this.worker) {
        this.modelReady.set(false);
        this.loadModel();
      }
    }
    this.namesOn.set(st.namesOn);
    await this.loadFile(file, rec, true);
  }

  /** Put a saved project's work back (just after reset, before transcribing). */
  private applyRestore(rec: ProjectRecord): void {
    const caps: SpeechSegment[] = rec.captions.map(plainCaption);
    this.captions.set(caps);
    this.done = rec.done.map(([a, b]) => [a, b] as [number, number]);
    this.doneMs.set(this.done.reduce((a, [x, y]) => a + (y - x), 0));
    // Faces already analysed count as done where the lines are already decided
    // (transcribed); anywhere else they are analysed again for the new lines.
    if (rec.settings.namesOn) {
      this.faceDone = overlapOf(rec.facesDone ?? [], this.done);
      this.faceDoneMs.set(this.faceDone.reduce((a, [x, y]) => a + (y - x), 0));
    }
    const frozen = new Map<SpeechSegment, FrozenLine>();
    rec.speakers.forEach((sp, i) => {
      if (!sp || !caps[i]) return;
      frozen.set(caps[i], { key: sp.speaker ? this.liveKeyFor(sp.speaker) : null, auto: sp.auto, edited: sp.edited });
      if (sp.auto) this.noteUnknown(sp.auto);
    });
    this.frozen.set(frozen);
    this.marks.set(
      rec.marks
        .map((m) => ({
          id: ++this.markSeq,
          lines: m.lineIndexes.map((i) => caps[i]).filter((c): c is SpeechSegment => !!c),
          choice: {
            category: m.category,
            mainSpeakers: m.mainSpeakers.map((r) => ({ ...r, key: this.liveKeyFor(r) })),
            participants: m.participants.map((r) => ({ ...r, key: this.liveKeyFor(r) })),
          },
        }))
        .filter((m) => m.lines.length),
    );
    this.pendingSeekMs = rec.positionMs;
  }

  /** The live key for a saved speaker (registered so it names itself). */
  private liveKeyFor(r: SpeakerRef): string {
    const k = r.profileId ? `prof:${r.profileId}` : `ref:${r.key}`;
    if (!this.knownRefs.has(k)) this.knownRefs.set(k, { key: r.key, profileId: r.profileId, name: r.name, imageUrl: r.imageUrl });
    this.noteUnknown(r);
    return k;
  }

  private noteUnknown(r: SpeakerRef): void {
    const m = /^person:(\d+)$/.exec(r.key);
    if (m) this.unknownBase = Math.max(this.unknownBase, Number(m[1]));
  }

  /** Each line's speaker as it stands (null = not decided yet). */
  private currentSpeakers(): (ProjectSpeaker | null)[] {
    const { lines, byKey, autoRefs } = this.plan();
    const frozen = this.frozen();
    const fix = this.lineFix();
    return this.captions().map((c, i) => {
      const fr = frozen.get(c);
      const l = lines[i];
      if (!l || !(fr || fix.has(c) || this.speakerCache.has(c))) return null;
      const sp = l.key ? (byKey.get(l.key) ?? null) : null;
      const auto = fr ? fr.auto : l.autoKey ? (autoRefs.get(l.autoKey) ?? null) : null;
      return { speaker: sp ? plainRef(sp) : null, auto: auto ? plainRef(auto) : null, edited: l.edited };
    });
  }

  /**
   * Keep every decided speaker without the face tracker (before names go
   * off): corrections and categories then survive turning names back on.
   */
  private freezeDecisions(): void {
    const speakers = this.currentSpeakers();
    const caps = this.captions();
    const frozen = new Map<SpeechSegment, FrozenLine>();
    speakers.forEach((sp, i) => {
      if (sp) frozen.set(caps[i], { key: sp.speaker ? this.liveKeyFor(sp.speaker) : null, auto: sp.auto, edited: sp.edited });
    });
    const { byKey } = this.plan();
    const relink = (list: SpeakerRef[]) =>
      resolveDraftSpeakers(list, byKey).map((r) => ({ ...r, key: this.liveKeyFor(r) }));
    this.marks.set(
      this.marks().map((m) => ({
        ...m,
        choice: { ...m.choice, mainSpeakers: relink(m.choice.mainSpeakers), participants: relink(m.choice.participants) },
      })),
    );
    this.frozen.set(frozen);
    this.lineFix.set(new Map());
    this.renames.set(new Map());
  }

  private snapshot(meta: ProjectRecord): ProjectRecord {
    return {
      ...meta,
      updatedAtMs: Date.now(),
      settings: { language: this.language, highAccuracy: this.highAccuracy, namesOn: this.namesOn() },
      durationMs: this.durationMs() || meta.durationMs,
      positionMs: this.positionMs(),
      captions: this.captions().map(plainCaption),
      done: this.done.map(([a, b]) => [a, b] as [number, number]),
      facesDone: this.namesOn() ? this.faceDone.map(([a, b]) => [a, b] as [number, number]) : [],
      speakers: this.currentSpeakers(),
      marks: this.draftSegments().map((d) => ({
        lineIndexes: d.lineIndexes,
        category: d.category,
        mainSpeakers: d.mainSpeakers.map(plainRef),
        participants: d.participants.map(plainRef),
      })),
    };
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      this.saveNow();
    }, 2000);
  }

  /** Write the open project now. */
  private saveNow(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    const p = this.project();
    if (!p || !this.isBrowser) return;
    const rec = this.snapshot(p);
    this.saveState.set('saving');
    ProjectStore.put(rec).catch((e) =>
      this.zone.run(() => this.error.set(`Couldn't save the project in this browser (${e?.message ?? e}).`)),
    );
    const dir = rec.folder;
    if (!dir || !rec.projectFile) {
      this.saveState.set('saved');
      return;
    }
    const json = toProjectFile(rec);
    const srt = rec.captions.length ? savedSrt(toSavedLines(this.savedLineDrafts())) : null;
    this.folderWrites = this.folderWrites
      .then(async () => {
        await ProjectStore.writeText(dir, rec.projectFile!, json);
        if (srt) await ProjectStore.writeText(dir, srtFileName(rec.file.name), srt);
        this.zone.run(() => this.saveState.set('saved'));
      })
      .catch((e) =>
        this.zone.run(() => {
          this.saveState.set('error');
          this.error.set(`Couldn't save to the project folder "${dir.name}" (${e?.message ?? e}) — it's still kept in this browser.`);
        }),
      );
  }

  private readonly onPageHide = () => this.saveNow();

  onVideoMeta(): void {
    const v = this.videoRef?.nativeElement;
    if (!v || this.pendingSeekMs === null) return;
    v.currentTime = this.pendingSeekMs / 1000;
    this.positionMs.set(this.pendingSeekMs);
    this.pendingSeekMs = null;
  }

  /** The browser can't read the video any more (moved / deleted while open). */
  onVideoError(): void {
    if (this.project()) this.videoMissing.set(true);
  }

  /** The status chip of a recent project. */
  projectStatus(p: ProjectSummary): { label: string; tone: 'ok' | 'warn' | 'busy' | 'done' } {
    switch (this.projectState()[p.id]) {
      case 'missing':
        return { label: 'Video missing', tone: 'warn' };
      case 'folder-missing':
        return { label: 'Folder missing', tone: 'warn' };
      case 'needs-permission':
        return { label: 'Allow access', tone: 'warn' };
      case 'no-handle':
        return { label: 'Choose the video', tone: 'warn' };
      case 'opening':
        return { label: 'Opening…', tone: 'busy' };
    }
    if (!p.folder) return { label: 'Not in a folder', tone: 'warn' };
    if (p.saved) return { label: 'Saved to library', tone: 'done' };
    const pct = this.projectPct(p);
    return pct >= 100 ? { label: 'Ready to save', tone: 'ok' } : { label: `Processing · ${pct}%`, tone: 'busy' };
  }

  // ── Timeline (under the video) ────────────────────────────────────────

  /** Speaker colours on the timeline, by saved key. */
  private static readonly PALETTE = ['#6b8cff', '#3ad68a', '#f2a93b', '#e06bd8', '#4cc9f0', '#ff7a7a', '#b8e05a', '#c39bff'];

  readonly timeline = computed(() => {
    const total = this.durationMs();
    if (!total) return null;
    this.doneMs();
    this.faceDoneMs();
    const { lines, byKey } = this.plan();
    const names = this.namesOn();
    const colourOf = new Map<string, string>();
    const pct = (ms: number) => Math.max(0, Math.min(100, (ms / total) * 100));
    const blocks = this.captions().map((c, i) => {
      const key = names ? lines[i]?.key : null;
      const ref = key ? byKey.get(key) : null;
      let colour = '#5d6576';
      if (ref) {
        if (!colourOf.has(ref.key)) colourOf.set(ref.key, LiveVideoSubtitlesComponent.PALETTE[colourOf.size % 8]);
        colour = colourOf.get(ref.key)!;
      }
      return {
        c,
        left: pct(c.startMs),
        width: Math.max(0.25, pct(c.endMs) - pct(c.startMs)),
        colour,
        title: `${fmtTime(c.startMs)} ${ref ? ref.name + ': ' : ''}${c.text}`,
      };
    });
    const ranges = (list: [number, number][]) => list.map(([a, b]) => ({ left: pct(a), width: pct(b) - pct(a) }));
    const step = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].find((s) => total / 1000 / s <= 10) ?? 7200;
    const ticks: { left: number; label: string }[] = [];
    for (let t = 0; t <= total; t += step * 1000) ticks.push({ left: pct(t), label: fmtTime(t) });
    const bands = this.marks().map((m) => ({
      m,
      left: pct(m.lines[0].startMs),
      width: Math.max(0.5, pct(m.lines[m.lines.length - 1].endMs) - pct(m.lines[0].startMs)),
    }));
    return {
      blocks,
      done: ranges(this.done),
      gaps: ranges(this.missing()),
      faces: names ? ranges(this.faceDone) : [],
      faceGaps: ranges(this.faceMissing()),
      ticks,
      bands,
    };
  });

  readonly playheadPct = computed(() => {
    const total = this.durationMs();
    return total ? Math.min(100, (this.positionMs() / total) * 100) : 0;
  });

  private scrubbing = false;

  onTimelineDown(ev: PointerEvent): void {
    this.scrubbing = true;
    (ev.currentTarget as HTMLElement).setPointerCapture?.(ev.pointerId);
    this.scrubTo(ev);
  }

  onTimelineMove(ev: PointerEvent): void {
    if (this.scrubbing) this.scrubTo(ev);
  }

  onTimelineUp(): void {
    this.scrubbing = false;
  }

  private scrubTo(ev: PointerEvent): void {
    const el = ev.currentTarget as HTMLElement;
    const v = this.videoRef?.nativeElement;
    const total = this.durationMs();
    if (!v || !total) return;
    const r = el.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
    v.currentTime = (f * total) / 1000;
    this.positionMs.set(Math.round(f * total));
  }

  /** Number of different speakers named so far. */
  readonly speakerCount = computed(() => (this.namesOn() ? this.livePeople().length : 0));

  /** Progress of a project: subtitles, and faces when names are on (the lower). */
  projectPct(p: ProjectSummary): number {
    if (!p.durationMs) return 0;
    const done = p.settings.namesOn ? Math.min(p.doneMs, p.facesDoneMs ?? 0) : p.doneMs;
    return Math.min(100, Math.round((done / p.durationMs) * 100));
  }

  when(ms: number): string {
    return new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }

  private async loadFile(file: File, project: ProjectRecord | null = null, restore = false): Promise<void> {
    if (!this.isBrowser) return;
    this.reset();
    if (project && restore) this.applyRestore(project);
    this.project.set(project);
    this.savedNotice.set('');
    this.file = file;
    this.fileName.set(file.name);
    const url = URL.createObjectURL(file);
    this.videoUrl.set(url);
    this.ensureWorker();
    this.decoding.set(true);
    this.status.set('Reading the soundtrack…');
    try {
      this.pcm = await this.decodeAudio(file);
      this.durationMs.set(Math.round((this.pcm.length / 16000) * 1000));
      this.status.set(this.modelReady() ? '' : 'Loading the speech model…');
      this.pump();
      if (this.namesOn()) this.startFaces();
    } catch (e: any) {
      this.error.set(
        `Couldn't read the audio from this file (${e?.message ?? e}). ` +
          'Try an MP4 (H.264/AAC) or WebM video.',
      );
      this.status.set('');
    } finally {
      this.decoding.set(false);
    }
  }

  /** Decode the whole soundtrack once, straight to 16 kHz mono. */
  private async decodeAudio(file: File): Promise<Float32Array> {
    const buf = await file.arrayBuffer();
    const ctx = new AudioContext({ sampleRate: 16000 });
    try {
      const audio = await ctx.decodeAudioData(buf);
      const n = audio.length;
      if (audio.numberOfChannels === 1) return audio.getChannelData(0).slice();
      const out = new Float32Array(n);
      for (let ch = 0; ch < audio.numberOfChannels; ch++) {
        const d = audio.getChannelData(ch);
        for (let i = 0; i < n; i++) out[i] += d[i];
      }
      const k = 1 / audio.numberOfChannels;
      for (let i = 0; i < n; i++) out[i] *= k;
      return out;
    } finally {
      ctx.close();
    }
  }

  // ── Settings ──────────────────────────────────────────────────────────

  /** Settings that transcribe again lose the work: ask first. */
  private okToRestart(): boolean {
    if (!this.captions().length) return true;
    return confirm(
      'Changing this transcribes the video again from the start: the subtitles, your text and speaker changes and the categories so far are cleared. Continue?',
    );
  }

  onLanguageChange(): void {
    if (!this.okToRestart()) {
      const back = this.lastLanguage;
      setTimeout(() => (this.language = back));
      return;
    }
    this.lastLanguage = this.language;
    this.savePref(PREF_LANGUAGE, this.language ?? '');
    // Standard accuracy uses an English-only model for English: switching
    // to/from English swaps the model.
    if (!this.highAccuracy && this.worker) {
      this.modelReady.set(false);
      this.restartSpeech();
      this.loadModel();
      return;
    }
    this.restartSpeech();
  }

  onLiveAccuracyChange(): void {
    this.savePref(PREF_LIVE_ACCURACY, this.liveHighAccuracy ? '1' : '0');
  }

  onAccuracyChange(): void {
    if (!this.okToRestart()) {
      const back = this.lastHighAccuracy;
      setTimeout(() => (this.highAccuracy = back));
      return;
    }
    this.lastHighAccuracy = this.highAccuracy;
    this.savePref(PREF_ACCURACY, this.highAccuracy ? '1' : '0');
    this.modelReady.set(false);
    this.restartSpeech();
    this.loadModel();
  }

  onNoiseChange(on: boolean): void {
    this.removeNoise.set(on);
    this.savePref(PREF_DENOISE, on ? '1' : '0');
    this.denoise.set(this.videoRef?.nativeElement ?? null, on).catch((e) => this.denoiseFailed(e));
  }

  /** Diagnostics: the delay noise removal adds to the sound. */
  noiseDelayText(): string {
    const ms = this.removeNoise() ? this.denoise.delayMs() : null;
    return ms === null ? 'off' : `on · about ${ms} ms added to the sound`;
  }

  private denoiseFailed(e: unknown): void {
    this.removeNoise.set(false);
    this.error.set(`Background noise removal isn't available in this browser (${(e as any)?.message ?? e}).`);
  }

  onNamesChange(on: boolean): void {
    if (!on && this.namesOn()) this.freezeDecisions();
    this.namesOn.set(on);
    this.savePref(PREF_NAMES, on ? '1' : '0');
    if (on) {
      if (this.pcm) this.startFaces();
    } else {
      this.stopFaces();
    }
  }

  /** Throw away captions and transcribe again from the playhead. */
  private restartSpeech(): void {
    this.generation++;
    this.pending.clear();
    this.busy = false;
    this.done = [];
    this.captions.set([]);
    // Marks point at the old lines: they go with them.
    this.marks.set([]);
    this.clearLineSelection();
    this.markOpen.set(false);
    this.lineFix.set(new Map());
    this.renames.set(new Map());
    this.frozen.set(new Map());
    this.knownRefs.clear();
    this.unknownBase = 0;
    this.pickLine.set(null);
    this.editLine.set(null);
    this.speakerCache.clear();
    this.shownUnknown.clear();
    this.doneMs.set(0);
    this.audioMsDone = 0;
    this.workMsDone = 0;
    this.speed.set(null);
    this.filling.set(false);
    this.pump();
  }

  /** Transcribe (and analyse faces for) all the missing parts without playing. */
  fillMissing(): void {
    this.filling.set(true);
    this.pump();
  }

  /** Filling ends once nothing is missing. */
  private checkFillDone(): void {
    if (!this.filling()) return;
    const total = this.durationMs();
    if (missingRanges(this.done, total).length) return;
    if (this.namesOn() && missingRanges(this.faceDone, total).length) return;
    this.filling.set(false);
    this.notice('Subtitles and faces are done — you can save now.');
  }

  /** Total length of the parts missing faces. */
  faceMissingMs(): number {
    return this.faceMissing().reduce((a, [s, e]) => a + (e - s), 0);
  }

  stopFilling(): void {
    this.filling.set(false);
  }

  /** Jump to a missing part (playing from there fills it too). */
  goToMissing(startMs: number): void {
    const v = this.videoRef?.nativeElement;
    if (v) v.currentTime = startMs / 1000;
    this.positionMs.set(startMs);
    this.missingOpen.set(false);
    this.pump();
  }

  /** Total length of the missing parts. */
  missingMs(): number {
    return this.missing().reduce((a, [s, e]) => a + (e - s), 0);
  }

  // ── Speech worker ─────────────────────────────────────────────────────

  private ensureWorker(): void {
    if (this.worker) return;
    this.worker = new Worker(new URL('./speech.worker', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => this.zone.run(() => this.onWorker(data));
    this.worker.onerror = (e) =>
      this.zone.run(() => this.error.set(`Speech worker failed: ${e.message || 'unknown error'}`));
    this.loadModel();
    this.tick = setInterval(() => this.zone.run(() => this.onTick()), 100);
  }

  private loadModel(): void {
    this.loadFiles.clear();
    this.loadPct.set(0);
    this.status.set('Loading the speech model…');
    this.worker?.postMessage({ type: 'load', highAccuracy: this.highAccuracy, english: this.language === 'en' });
  }

  private onWorker(data: any): void {
    switch (data.type) {
      case 'progress': {
        this.loadFiles.set(data.file, { loaded: data.loaded ?? 0, total: data.total ?? 0 });
        let loaded = 0;
        let total = 0;
        this.loadFiles.forEach((f) => {
          loaded += f.loaded;
          total += f.total;
        });
        if (total > 0) this.loadPct.set(Math.round((loaded / total) * 100));
        break;
      }
      case 'ready':
        this.modelReady.set(true);
        this.modelLabel.set(data.model);
        this.device.set(data.device === 'webgpu' ? 'GPU (WebGPU)' : 'CPU (WASM)');
        this.loadPct.set(null);
        this.status.set('');
        this.pump();
        break;
      case 'result':
        this.onResult(data.id, data.segments, data.ms);
        break;
      case 'error': {
        const job = data.id != null ? this.pending.get(data.id) : undefined;
        if (data.id != null) this.pending.delete(data.id);
        this.busy = false;
        if (job && job.gen !== this.generation) return; // stale
        this.error.set(data.message);
        if (job) {
          // Skip the chunk that failed rather than stalling playback.
          markDone(this.done, job.startMs, job.endMs);
          this.pump();
        }
        break;
      }
    }
  }

  // ── Live transcription ────────────────────────────────────────────────

  /**
   * Transcribe the next not-yet-done chunk from the playhead, one at a time,
   * up to {@link SPEECH_LEAD_MS} ahead (the 100 ms tick resumes it as the
   * video plays).
   */
  private pump(): void {
    if (this.busy || !this.pcm || !this.modelReady() || !this.worker) return;
    const total = this.durationMs();
    const pos = this.positionMs();
    let start = nextUndone(this.done, pos);
    if (start >= total || start > pos + SPEECH_LEAD_MS) {
      // Nothing to do near the playhead. Filling: take the next gap anywhere.
      const gaps = this.filling() ? missingRanges(this.done, total) : [];
      if (!gaps.length) {
        this.status.set('');
        this.checkFillDone();
        return;
      }
      start = (gaps.find(([s]) => s >= pos) ?? gaps[0])[0];
    }
    const end = this.chunkEnd(start, total);
    const audio = this.pcm.slice(Math.floor(start * 16), Math.floor(end * 16));
    const id = this.nextId++;
    this.pending.set(id, { gen: this.generation, startMs: start, endMs: end });
    this.busy = true;
    this.worker.postMessage(
      { type: 'transcribe', id, audio, startMs: start, language: this.language },
      [audio.buffer],
    );
  }

  /**
   * End of the chunk starting at `start`: 30 s on, moved back to the middle
   * of the longest pause in its last {@link CUT_SEARCH_MS} so no word is cut
   * in half — and never past the next already-done stretch.
   */
  private chunkEnd(start: number, total: number): number {
    let end = Math.min(start + CHUNK_MS, total);
    for (const [s] of this.done) if (s > start && s < end) end = s;
    if (end >= total || end - start < CHUNK_MS || !this.pcm) return end;
    const from = end - CUT_SEARCH_MS;
    const voiced = voiceFrames(this.pcm.subarray(Math.floor(from * 16), Math.floor(end * 16)));
    let best = -1;
    let bestLen = 0;
    let runStart = -1;
    for (let i = 0; i <= voiced.length; i++) {
      if (i < voiced.length && !voiced[i]) {
        if (runStart < 0) runStart = i;
      } else if (runStart >= 0) {
        if (i - runStart >= bestLen) {
          bestLen = i - runStart;
          best = runStart + Math.floor((i - runStart) / 2);
        }
        runStart = -1;
      }
    }
    return best >= 0 ? Math.round(from + best * VOICE_FRAME_MS) : end;
  }

  private onResult(id: number, segments: SpeechSegment[], ms: number): void {
    const job = this.pending.get(id);
    this.pending.delete(id);
    this.busy = false;
    if (!job || job.gen !== this.generation || !this.pcm) return;
    const voiced = voiceFrames(
      this.pcm.subarray(Math.floor(job.startMs * 16), Math.floor(job.endMs * 16)),
    );
    const fresh = shapeCaptions(segments).map((s) => trimToVoice(s, voiced, job.startMs));
    this.captions.update((list) =>
      // Lines corrected by hand are never replaced.
      [...list.filter((c) => c.autoText != null || c.endMs <= job.startMs || c.startMs >= job.endMs), ...fresh].sort(
        (a, b) => a.startMs - b.startMs,
      ),
    );
    markDone(this.done, job.startMs, job.endMs);
    this.doneMs.set(this.done.reduce((a, [s, e]) => a + (e - s), 0));
    this.audioMsDone += job.endMs - job.startMs;
    this.workMsDone += ms;
    this.speed.set(this.workMsDone > 0 ? this.audioMsDone / this.workMsDone : null);
    this.pump();
  }

  // ── Faces: who is speaking ────────────────────────────────────────────

  private async startFaces(): Promise<void> {
    const url = this.videoUrl();
    if (!url || this.analyser) return;
    const gen = ++this.faceGen;
    this.facesStatus.set('Loading face models…');
    try {
      const { FaceAnalyser } = await import('./face-analyser');
      if (gen !== this.faceGen) return;
      this.analyser = new FaceAnalyser(url, (pct) =>
        this.zone.run(() => this.facesStatus.set(`Loading face models… ${pct}%`)),
      );
      const [device, profiles] = await Promise.all([this.analyser.init(), this.ensureProfiles()]);
      if (gen !== this.faceGen) return;
      this.faceDevice.set(device);
      this.tracker = new PeopleTracker(profiles, FACE_STEP_MS);
      this.zone.runOutsideAngular(async () => {
        if (this.analyser?.panes) await this.scanForMainSpeaker(gen);
        if (gen !== this.faceGen) return;
        this.zone.run(() => this.facesStatus.set(''));
        await this.faceLoop(gen);
      });
    } catch (e: any) {
      if (gen !== this.faceGen) return;
      this.facesStatus.set('');
      this.error.set(`Names unavailable: ${e?.message ?? e}`);
      this.stopFaces();
    }
  }

  /** Sample the whole video once to see who it follows. */
  private async scanForMainSpeaker(gen: number): Promise<void> {
    this.mainTally = new MainSpeakerTally();
    this.zone.run(() => this.facesStatus.set('Finding the main speaker across the cameras…'));
    const total = this.durationMs();
    for (let i = 0; i < MAIN_SCAN_FRAMES; i++) {
      const t = (total * (i + 0.5)) / MAIN_SCAN_FRAMES;
      try {
        const { faces, embed } = await this.analyser!.analyse(t);
        if (gen !== this.faceGen || !this.tracker) return;
        const tracked = await this.tracker.track(t, faces, embed);
        if (gen !== this.faceGen || !this.tracker) return;
        this.mainTally.seed(tracked.map((f) => f.personId), total / MAIN_SCAN_FRAMES);
      } catch {
        if (gen !== this.faceGen) return; // a frame can be skipped
      }
    }
    this.tracker?.breakTrack();
  }

  private async ensureProfiles(): Promise<Profile[]> {
    try {
      const list = await loadProfilesCached(this.firestore, this.injector, (n) =>
        this.zone.run(() => this.profileCount.set(n)),
      );
      this.profileCount.set(list.length);
      return list;
    } catch (e: any) {
      // Faces still work (who is talking); everyone just shows as Unknown.
      this.error.set(`Couldn't load face profiles (${e?.message ?? e}) — speakers will show as Unknown.`);
      this.profileCount.set(0);
      return [];
    }
  }

  private stopFaces(): void {
    // Corrections that name tracker people go with the tracker (see freezeDecisions).
    this.renames?.set(new Map());
    this.lineFix?.set(new Map());
    this.faceGen++;
    this.analyser?.dispose();
    this.analyser = null;
    this.tracker = null;
    this.mainTally = null;
    this.lineLevels.clear();
    this.faces.clear();
    this.faceTimes = [];
    this.faceDone = [];
    this.faceDoneMs.set(0);
    this.speakerCache.clear();
    this.shownUnknown.clear();
    this.caption.set(null);
    this.speakerBox.set(null);
    this.facesStatus.set('');
  }

  /**
   * Analyse frames every {@link FACE_STEP_MS} from the playhead forward, a
   * burst at a time, staying within {@link FACE_LEAD_MS} of the playhead and
   * {@link FACE_OVER_SPEECH_MS} of the transcribed speech.
   */
  private async faceLoop(gen: number): Promise<void> {
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    while (gen === this.faceGen && this.analyser && this.tracker) {
      const total = this.durationMs();
      const pos = this.positionMs();
      let next = nextUndone(this.faceDone, pos);
      const speechReach = nextUndone(this.done, pos);
      if (next >= total || next > pos + FACE_LEAD_MS || next > speechReach + FACE_OVER_SPEECH_MS) {
        // Nothing to do near the playhead. Filling: take the next gap anywhere.
        const gaps = this.filling() ? missingRanges(this.faceDone, total) : [];
        if (!gaps.length) {
          if (this.filling()) this.zone.run(() => this.checkFillDone());
          await sleep(200);
          continue;
        }
        next = (gaps.find(([s]) => s >= pos) ?? gaps[0])[0];
      }
      let burstEnd = Math.min(next + FACE_BURST_MS, total);
      for (const [s] of this.faceDone) if (s > next && s < burstEnd) burstEnd = s;
      let t = next;
      try {
        for (; t < burstEnd; t += FACE_STEP_MS) {
          const { faces, embed } = await this.analyser.analyse(t);
          if (gen !== this.faceGen || !this.tracker) return;
          const tracked = await this.tracker.track(t, faces, embed);
          if (gen !== this.faceGen) return;
          this.addFaces(t, tracked);
          this.mainTally?.see(tracked.map((f) => f.personId), FACE_STEP_MS);
        }
      } catch (e: any) {
        if (gen !== this.faceGen) return;
        this.zone.run(() => this.error.set(`Face analysis: ${e?.message ?? e}`));
        await sleep(1000);
      }
      if (gen !== this.faceGen) return;
      markDone(this.faceDone, next, Math.max(t, next + 1));
      const tm = this.analyser?.timings;
      this.zone.run(() => {
        this.faceDoneMs.set(this.faceDone.reduce((a, [s, e]) => a + (e - s), 0));
        this.faceVersion.update((v) => v + 1);
        this.checkFillDone();
        if (tm && tm.frames) {
          const per = (x: number) => Math.round(x / tm.frames);
          this.faceTimingText.set(
            `${tm.frames} frames · ${per(tm.seekMs + tm.workerMs + tm.meshMs + tm.embedMs)} ms/frame ` +
              `(read ${per(tm.seekMs)}, detect ${per(tm.workerMs)}, lips ${per(tm.meshMs)} on ` +
              `${this.analyser?.meshDelegate || '?'}, ID ${per(tm.embedMs)}; ${tm.embeds} IDs) · ` +
              `yaw ${this.analyser?.lastYaws.join('/') || '—'}`,
          );
        }
      });
    }
  }

  private addFaces(t: number, list: TrackedFace[]): void {
    if (!this.faces.has(t)) {
      // Insert keeping faceTimes sorted.
      let lo = 0;
      let hi = this.faceTimes.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (this.faceTimes[mid] < t) lo = mid + 1;
        else hi = mid;
      }
      this.faceTimes.splice(lo, 0, t);
    }
    this.faces.set(t, list);
  }

  /** Index of the first analysed frame at or after `t`. */
  private firstFaceIndex(t: number): number {
    let lo = 0;
    let hi = this.faceTimes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.faceTimes[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Faces on screen at `pos`: the nearest frame ≤ 700 ms before or ≤ 300 ms after. */
  private facesAt(pos: number): TrackedFace[] {
    const i = this.firstFaceIndex(pos + 1);
    const before = i > 0 ? this.faceTimes[i - 1] : null;
    const after = i < this.faceTimes.length ? this.faceTimes[i] : null;
    if (before !== null && pos - before <= 700) return this.faces.get(before)!;
    if (after !== null && after - pos <= 300) return this.faces.get(after)!;
    return [];
  }

  private facesCover(fromMs: number, toMs: number): boolean {
    const from = Math.max(0, fromMs);
    const to = Math.min(toMs, this.durationMs());
    return nextUndone(this.faceDone, from) >= to;
  }

  /**
   * Speaker for line `c`. With `forCaption`, a line on screen before its
   * faces are analysed is decided from its first {@link DECIDE_AFTER_MS}, or
   * stays "Unknown" while shown if faces haven't reached that by
   * {@link GIVE_UP_AFTER_MS} (the transcript fills the name in later).
   */
  private speakerOf(c: SpeechSegment, forCaption = false): SpeakerPick {
    if (forCaption && this.shownUnknown.has(c)) return { personId: null, basis: 'notAnalysed', activity: new Map() };
    const cached = this.speakerCache.get(c);
    if (cached) return cached;
    if (this.facesCover(c.startMs - 500, c.endMs + 500)) return this.decide(c);
    const pos = this.positionMs();
    if (forCaption && pos >= c.startMs) {
      if (this.facesCover(c.startMs - 500, Math.min(c.startMs + DECIDE_AFTER_MS, c.endMs))) {
        return this.decide(c);
      }
      if (pos >= c.startMs + GIVE_UP_AFTER_MS || pos >= c.endMs) {
        this.shownUnknown.add(c);
        return { personId: null, basis: 'notAnalysed', activity: new Map() };
      }
      return { personId: null, basis: 'pending', activity: new Map() };
    }
    return this.computeSpeaker(c); // provisional, not cached
  }

  private decide(c: SpeechSegment): SpeakerPick {
    const p = this.computeSpeaker(c);
    this.speakerCache.set(c, p);
    return p;
  }

  private computeSpeaker(c: SpeechSegment): SpeakerPick {
    // Turn continuity: who said the previous line, if it was recent.
    const list = this.captions();
    const i = list.indexOf(c);
    let previous: number | null = null;
    if (i > 0 && c.startMs - list[i - 1].endMs < 3000) {
      previous = this.speakerCache.get(list[i - 1])?.personId ?? null;
    }
    const multi = this.mainTally !== null;
    const samples: FaceSample[] = [];
    for (let k = this.firstFaceIndex(c.startMs - 500); k < this.faceTimes.length; k++) {
      const t = this.faceTimes[k];
      if (t > c.endMs + 500) break;
      for (const f of this.faces.get(t)!) {
        samples.push({
          timeMs: t,
          personId: multi ? this.tracker!.canonical(f.personId) : f.personId,
          area: f.box[2] * f.box[3],
          mouth: f.mouth,
          pane: f.pane,
        });
      }
    }
    if (!multi) return pickSpeaker(c, samples, previous);
    return pickSpeaker(c, samples, previous, this.mainTally!.main((id) => this.tracker!.canonical(id)), this.isQuiet(c, list.slice(0, i)));
  }

  private isQuiet(c: SpeechSegment, before: SpeechSegment[]): boolean {
    const level = (s: SpeechSegment): number => {
      let v = this.lineLevels.get(s);
      if (v === undefined) {
        v = this.pcm ? peakLevel(this.pcm, s.startMs, s.endMs) : 0;
        this.lineLevels.set(s, v);
      }
      return v;
    };
    const levels: number[] = before.map((s) => level(s));
    levels.push(level(c));
    return isQuietLine(level(c), levels);
  }

  private person(id: number | null): Person | null {
    return id === null ? null : (this.tracker?.people[id] ?? null);
  }

  /** Name shown in the transcript for line `c` ('' when names are off). */
  transcriptName(c: SpeechSegment): { name: string; recognised: boolean } | null {
    this.faceVersion(); // re-read when faces change
    if (!this.namesOn()) return null;
    const fixed = this.fixedSpeaker(c);
    if (fixed !== undefined) return { name: fixed?.name ?? 'No speaker', recognised: !!fixed?.profileId };
    if (!this.tracker) return { name: '…', recognised: false };
    if (!this.speakerCache.has(c) && !this.facesCover(c.startMs - 500, c.endMs + 500)) {
      return { name: '…', recognised: false };
    }
    const l = this.planLine(c);
    const r = l?.key ? this.plan().byKey.get(l.key) : null;
    return { name: r?.name ?? 'Unknown', recognised: !!r?.profileId };
  }

  // ── Playback ──────────────────────────────────────────────────────────

  /** The line to caption at `pos` (held {@link CAPTION_HOLD_MS} past its end). */
  private lineAt(pos: number, list: SpeechSegment[]): SpeechSegment | null {
    let recent: SpeechSegment | null = null;
    for (const s of list) {
      if (s.startMs > pos) break;
      if (pos < s.endMs) return s;
      if (pos - s.endMs <= CAPTION_HOLD_MS) recent = s;
    }
    return recent;
  }

  /** Every 100 ms: caption, speaker box, and wait for speech if it's behind. */
  private onTick(): void {
    const v = this.videoRef?.nativeElement;
    if (!v) return;
    // Hold playback until the face models are ready (names would be wrong / missing).
    if (this.facesLoading()) {
      if (!v.paused) {
        this.playWanted.set(true);
        v.pause();
      }
    } else if (this.playWanted()) {
      this.playWanted.set(false);
      v.play().catch(() => undefined);
    }
    const pos = Math.round(v.currentTime * 1000);
    this.positionMs.set(pos);
    this.updateCaption(v);
    this.followTranscript();
    const total = this.durationMs();
    if (!this.pcm || !total) return;
    const lead = nextUndone(this.done, pos) - pos;
    const toEnd = nextUndone(this.done, pos) >= total;
    if (!v.paused && !toEnd && lead < MIN_LEAD_MS) {
      this.autoPaused = true;
      this.buffering.set(true);
      v.pause();
    } else if (this.autoPaused && (toEnd || lead >= RESUME_LEAD_MS)) {
      this.autoPaused = false;
      this.buffering.set(false);
      v.play().catch(() => undefined);
    }
    if (!this.busy) this.pump();
  }

  private updateCaption(v: HTMLVideoElement): void {
    const line = this.current();
    if (!line) {
      this.caption.set(null);
      this.speakerBox.set(null);
      this.captionBasis.set('');
      return;
    }
    if (!this.namesOn() || !this.tracker) {
      this.caption.set({ text: line.text, name: null, recognised: false });
      this.speakerBox.set(null);
      this.captionBasis.set('');
      return;
    }
    const pick = this.speakerOf(line, true);
    const p = this.person(pick.personId);
    this.captionBasis.set(BASIS_LABEL[pick.basis]);
    // Speech always gets a caption; while the name is being worked out
    // (first ~1.5 s), just the words.
    let name =
      pick.basis === 'pending' ? null : p && pick.basis === 'mostVisible' ? `${p.name}?` : (p?.name ?? 'Unknown');
    let recognised = p?.profileId != null;
    // The viewer's correction wins.
    const fixed = this.fixedSpeaker(line);
    const lineFixed = this.lineFix().has(line) || this.frozen().has(line);
    if (fixed !== undefined) {
      name = fixed?.name ?? null;
      recognised = !!fixed?.profileId;
    }
    this.caption.set({ text: line.text, name, recognised });
    // Only the speaker gets a box (not when this line was given to someone else by hand).
    const face = p && !lineFixed ? this.speakerFace(p) : undefined;
    this.speakerBox.set(face && name ? this.toScreen(v, face.box, name, recognised) : null);
  }

  /** The speaker's face now: in a split screen, their largest of the cameras. */
  private speakerFace(p: Person): TrackedFace | undefined {
    const faces = this.facesAt(this.positionMs());
    if (!this.mainTally) return faces.find((f) => f.personId === p.id);
    return faces
      .filter((f) => this.tracker!.canonical(f.personId) === p.id)
      .sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])[0];
  }

  /** Map a box in video pixels onto the displayed (letterboxed) video. */
  private toScreen(v: HTMLVideoElement, b: number[], name: string, recognised: boolean): SpeakerBox | null {
    const vw = v.videoWidth;
    const vh = v.videoHeight;
    if (!vw || !vh) return null;
    const s = Math.min(v.clientWidth / vw, v.clientHeight / vh);
    const ox = (v.clientWidth - vw * s) / 2;
    const oy = (v.clientHeight - vh * s) / 2;
    return { left: ox + b[0] * s, top: oy + b[1] * s, width: b[2] * s, height: b[3] * s, name, recognised };
  }

  onUserPlay(): void {
    const v = this.videoRef?.nativeElement;
    if (v && this.facesLoading()) {
      this.playWanted.set(true);
      v.pause();
      return;
    }
    if (this.removeNoise()) this.denoise.resume();
    // A play the viewer asked for while we were waiting keeps waiting.
    this.onTick();
  }

  /**
   * A click anywhere on the picture plays / pauses (not on the control bar or
   * the buttons over the video). A pause while waiting (for faces or for the
   * subtitles to get ahead) cancels the wait.
   */
  onPlayerClick(ev: MouseEvent): void {
    const v = this.videoRef?.nativeElement;
    if (!v || !onPicture(ev, v)) return;
    if (this.playWanted() || this.autoPaused) {
      this.playWanted.set(false);
      this.autoPaused = false;
      this.buffering.set(false);
      return;
    }
    if (v.paused) v.play().catch(() => undefined);
    else v.pause();
  }

  onUserPause(): void {
    const v = this.videoRef?.nativeElement;
    if (v && !this.autoPaused) this.buffering.set(false);
  }

  onSeeked(): void {
    const v = this.videoRef?.nativeElement;
    if (!v) return;
    this.positionMs.set(Math.round(v.currentTime * 1000));
    // The next chunk is picked from the new playhead (the one in flight
    // finishes first — it's at most a few seconds on a GPU).
    this.pump();
  }

  // ── Transcript follow ─────────────────────────────────────────────────

  private followedLine: SpeechSegment | null = null;
  private followResume?: ReturnType<typeof setTimeout>;

  /** Scroll the transcript so the line being spoken sits near the top third. */
  private followTranscript(force = false): void {
    const line = this.current();
    // Don't scroll away from a line being corrected.
    if (!this.follow() || this.editLine() || !line || (!force && line === this.followedLine)) return;
    this.followedLine = line;
    // After this tick's render, so the highlighted row exists.
    requestAnimationFrame(() => {
      const box = this.linesRef?.nativeElement;
      const el = box?.querySelector<HTMLElement>('.lvs-line-now');
      if (!box || !el) return;
      const offset = el.getBoundingClientRect().top - box.getBoundingClientRect().top;
      box.scrollTo({ top: box.scrollTop + offset - box.clientHeight / 3, behavior: 'smooth' });
    });
  }

  /** The viewer scrolled the transcript: stop following for a few seconds. */
  pauseFollow(): void {
    this.follow.set(false);
    clearTimeout(this.followResume);
    this.followResume = setTimeout(() => this.zone.run(() => this.followNow()), 6000);
  }

  followNow(): void {
    clearTimeout(this.followResume);
    this.follow.set(true);
    this.followTranscript(true);
  }

  // ── Full screen (video + captions + speaker box + transcript) ─────────

  toggleFullscreen(): void {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      this.stageRef?.nativeElement.requestFullscreen().catch(() => undefined);
    }
  }

  private readonly onFullscreenChange = () =>
    this.zone.run(() => {
      const stage = this.stageRef?.nativeElement;
      const el = document.fullscreenElement;
      // The browser's own video full screen hides captions and names: swap
      // it for ours.
      if (el && el === this.videoRef?.nativeElement && stage) {
        document.exitFullscreen().then(() => stage.requestFullscreen()).catch(() => undefined);
        return;
      }
      this.fullscreen.set(!!el && el === stage);
      this.followNow();
    });

  /** One line per person seen (diagnostics): name, closest profile, votes. */
  peopleSummary(): string[] {
    this.faceVersion();
    return (this.tracker?.people ?? []).map((p) => {
      const c = p.closest;
      const closest = c
        ? `closest ${c.name} ${c.score.toFixed(2)} (next ${c.second.toFixed(2)})`
        : this.profileCount() ? 'no frontal frame yet' : 'no profiles loaded';
      const votes = [...p.votes.values()].reduce((a, b) => Math.max(a, b), 0);
      return `#${p.id} ${p.profileId ? p.name : 'Unknown'} · ${closest}${votes ? ` · ${votes} votes` : ''}`;
    });
  }

  /** Avatar letters for a speaker name ('?' for Unknown). */
  initials(name: string): string {
    if (name === '…') return '…';
    if (name === 'Unknown') return '?';
    const parts = name.replace(/\?$/, '').trim().split(/\s+/);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() || '?';
  }

  seekTo(c: SpeechSegment): void {
    const v = this.videoRef?.nativeElement;
    if (v) v.currentTime = c.startMs / 1000 + 0.01;
    this.followNow();
  }

  isCurrent(c: SpeechSegment): boolean {
    return this.current() === c;
  }

  fmt(ms: number): string {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }

  // ── Prefs (per browser; defaults if storage is unavailable) ───────────

  private pref(key: string, fallback: string): string {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  }

  private savePref(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* private mode etc. — the setting just isn't remembered */
    }
  }

  // ── Save to the video library ─────────────────────────────────────────

  openSave(): void {
    if (!this.canSave() || !this.file) return;
    const saved = this.project()?.saved;
    this.saveTitle = saved?.title ?? this.project()?.name ?? this.file.name.replace(/\.[^.]+$/, '');
    this.saveEvent.set(saved?.event ?? null);
    this.eventQuery.set('');
    if (!this.events()) this.loadEvents();
    this.saveError.set('');
    this.savePct.set(0);
    this.saveStage.set('');
    this.saveOpen.set(true);
  }

  closeSave(): void {
    if (!this.saving()) this.saveOpen.set(false);
  }

  // ── Speakers as they will be saved (with corrections) ─────────────────

  /**
   * Every line's speaker after the viewer's corrections, recomputed when faces,
   * lines or corrections change. While processing a speaker is a live key
   * (`pid:<tracker id>`, `prof:<profileId>`, `ref:<saved key>`, see
   * {@link resolveLiveKey}); `byKey` turns any live key into the ref the saved
   * lines will use: a profile, or "Unknown n" (numbered by first appearance,
   * after any restored ones). Lines decided before (`frozen`) keep that.
   */
  readonly plan = computed<SpeakerPlan>(() => {
    this.faceVersion();
    const list = this.captions();
    const lineFix = this.lineFix();
    const renames = this.renames();
    const frozen = this.frozen();
    const on = this.namesOn();
    return untracked(() => {
      const tracker = on ? this.tracker : null;
      const unknownNo = new Map<number, number>();
      const base = this.unknownBase;
      const pidRef = (id: number): SpeakerRef | null => {
        const p = this.person(id);
        if (!p) return null;
        if (p.profileId) return profileSpeaker(p.profileId, p.name, p.imageUrl);
        if (!unknownNo.has(id)) unknownNo.set(id, base + unknownNo.size + 1);
        return unknownSpeaker(unknownNo.get(id)!);
      };
      const refOf = (key: string): SpeakerRef | null =>
        key.startsWith('pid:') ? pidRef(Number(key.slice(4))) : (this.knownRefs.get(key) ?? null);
      const lines: PlanLine[] = list.map((c) => {
        const fr = frozen.get(c);
        let start: string | null;
        let autoKey: string | null = null;
        if (fr) start = fr.key;
        else {
          const autoId = tracker ? this.speakerOf(c).personId : null;
          autoKey = autoId === null ? null : `pid:${autoId}`;
          start = autoKey;
        }
        const fix = lineFix.get(c);
        const raw = fix === undefined ? start : fix;
        const resolved = raw === null ? null : resolveLiveKey(raw, renames);
        const key = resolved === NO_SPEAKER ? null : resolved;
        return { key, autoKey, edited: fix !== undefined || !!fr?.edited || key !== start };
      });
      // Number unknowns by first appearance as the face matcher saw them.
      for (const l of lines) if (l.autoKey) refOf(l.autoKey);
      const byKey = new Map<string, SpeakerRef>();
      const add = (k: string | null) => {
        if (!k || byKey.has(k)) return;
        const r = refOf(resolveLiveKey(k, renames));
        if (r) byKey.set(k, r);
      };
      for (const l of lines) {
        add(l.key);
        add(l.autoKey);
      }
      for (const k of renames.keys()) add(k);
      for (const k of this.knownRefs.keys()) add(k);
      const autoRefs = new Map<string, SpeakerRef>();
      for (const l of lines) if (l.autoKey && !autoRefs.has(l.autoKey)) autoRefs.set(l.autoKey, refOf(l.autoKey)!);
      return { lines, byKey, autoRefs };
    });
  });

  private readonly lineIndex = computed(() => new Map(this.captions().map((c, i) => [c, i] as const)));

  private planLine(c: SpeechSegment): PlanLine | null {
    const i = this.lineIndex().get(c);
    return i === undefined ? null : (this.plan().lines[i] ?? null);
  }

  /**
   * The speaker of `c` when it isn't the face tracker's live pick — corrected
   * by the viewer or decided before (restored) — else undefined.
   */
  private fixedSpeaker(c: SpeechSegment): SpeakerRef | null | undefined {
    const l = this.planLine(c);
    if (!l || (!l.edited && !this.frozen().has(c))) return undefined;
    return l.key ? (this.plan().byKey.get(l.key) ?? null) : null;
  }

  savedLineDrafts(): LineDraft[] {
    const { lines, byKey, autoRefs } = this.plan();
    const frozen = this.frozen();
    const names = this.namesOn();
    return this.captions().map((c, i) => {
      const l = lines[i];
      const speaker = names && l?.key ? (byKey.get(l.key) ?? null) : null;
      const fr = frozen.get(c);
      const auto = !names ? null : fr ? fr.auto : l?.autoKey ? (autoRefs.get(l.autoKey) ?? null) : null;
      return { startMs: c.startMs, endMs: c.endMs, text: c.text, autoText: c.autoText, speaker, autoSpeaker: auto, edited: names && !!l?.edited };
    });
  }

  /** Marked categories, with speakers as the saved lines will name them. */
  private draftSegments(): DraftSegment[] {
    const { byKey } = this.plan();
    const list = this.captions();
    return this.marks().map((m) => ({
      lineIndexes: m.lines.map((c) => list.indexOf(c)).filter((i) => i >= 0),
      category: m.choice.category,
      mainSpeakers: resolveDraftSpeakers(m.choice.mainSpeakers, byKey),
      participants: resolveDraftSpeakers(m.choice.participants, byKey),
    }));
  }

  /** People in `lines` (all lines when omitted), named as they will be saved. */
  private livePeople(lines?: SpeechSegment[]): PersonCount[] {
    const { lines: plan, byKey } = this.plan();
    const list = this.captions();
    const want = lines ? new Set(lines) : null;
    const by = new Map<string, PersonCount>();
    list.forEach((c, i) => {
      if (want && !want.has(c)) return;
      const key = plan[i]?.key;
      const r = key ? byKey.get(key) : null;
      if (!key || !r) return;
      const p = by.get(r.key);
      if (p) p.lines++;
      else by.set(r.key, { speaker: { ...r, key }, lines: 1 });
    });
    return [...by.values()].sort((a, b) => b.lines - a.lines || a.speaker.name.localeCompare(b.speaker.name));
  }

  // ── Correct speakers while processing ─────────────────────────────────

  openLivePicker(c: SpeechSegment, ev: Event): void {
    ev.stopPropagation();
    if (!this.namesOn()) return;
    this.pickLine.set(c);
  }

  /** The picker's line: its speaker now and how many lines share it. */
  pickInfo(c: SpeechSegment): { current: SpeakerRef | null; same: number } {
    const l = this.planLine(c);
    const { byKey, lines } = this.plan();
    if (!l?.key) return { current: null, same: 1 };
    const r = byKey.get(l.key) ?? null;
    return { current: r ? { ...r, key: l.key } : null, same: lines.filter((x) => x.key === l.key).length };
  }

  pickPeople(): PersonCount[] {
    return this.livePeople();
  }

  onLivePicked(c: SpeechSegment, { speaker, all }: SpeakerChoice): void {
    // A searched profile becomes a live key of its own.
    let target: string = NO_SPEAKER;
    if (speaker) {
      if (/^(pid|prof|ref):/.test(speaker.key)) target = speaker.key;
      else target = this.liveKeyFor(speaker);
    }
    const from = this.planLine(c)?.key ?? null;
    if (all && from && from !== target) {
      const n = this.plan().lines.filter((l) => l.key === from).length;
      // Every key that now means `from`: tracker people (so their later lines
      // follow too), restored / picked speakers and lines fixed one by one.
      const keys = new Set<string>([...this.knownRefs.keys(), ...this.renames().keys()]);
      for (const p of this.tracker?.people ?? []) keys.add(`pid:${p.id}`);
      for (const l of this.plan().lines) if (l.key) keys.add(l.key);
      for (const v of this.lineFix().values()) keys.add(v);
      for (const f of this.frozen().values()) if (f.key) keys.add(f.key);
      this.renames.set(renameAll(this.renames(), keys, from, target));
      this.notice(`${n} lines changed — later lines by the same person follow.`);
    } else {
      const lineFix = new Map(this.lineFix());
      lineFix.set(c, target);
      this.lineFix.set(lineFix);
    }
    this.pickLine.set(null);
  }

  // ── Correct the words while processing ────────────────────────────────

  startEdit(c: SpeechSegment): void {
    // Paused so the line can be read and typed; the buffering pause would play again by itself.
    this.autoPaused = false;
    this.buffering.set(false);
    this.videoRef?.nativeElement.pause();
    this.editLine.set(c);
  }

  onTextSaved(c: SpeechSegment, text: string): void {
    if (this.editLine() !== c) return;
    // The same object, changed: its speaker and category are kept by identity.
    Object.assign(c, correctText(c, text));
    this.captions.update((list) => [...list]);
    this.editLine.set(null);
  }

  private notice(text: string): void {
    this.status.set(text);
    setTimeout(() => this.status() === text && this.status.set(''), 4000);
  }

  // ── Mark categories while processing ──────────────────────────────────

  lineKey(c: SpeechSegment): string {
    return String(c.startMs);
  }

  /** Line → its mark. */
  readonly markOf = computed(() => {
    const m = new Map<SpeechSegment, LineMark>();
    for (const mk of this.marks()) for (const c of mk.lines) m.set(c, mk);
    return m;
  });

  toggleLine(c: SpeechSegment, ev: MouseEvent): void {
    ev.stopPropagation();
    const list = this.captions();
    const locked = new Set([...this.markOf().keys()].map((x) => this.lineKey(x)));
    this.selectedKeys.set(
      toggleSelection(this.selectedKeys(), list.map((x) => this.lineKey(x)), this.lineKey(c), this.selAnchor, ev.shiftKey, locked),
    );
    this.selAnchor = this.lineKey(c);
  }

  clearLineSelection(): void {
    this.selectedKeys.set(new Set());
    this.selAnchor = null;
  }

  openMark(): void {
    const sel = this.selectedKeys();
    const lines = this.captions().filter((c) => sel.has(this.lineKey(c)));
    if (!lines.length) return;
    this.markEditing.set(null);
    this.markLines.set(lines);
    this.markPeople.set(this.livePeople(lines));
    this.markOpen.set(true);
  }

  editMark(m: LineMark): void {
    this.markEditing.set(m);
    this.markLines.set(m.lines);
    const people = this.livePeople(m.lines);
    for (const s of [...m.choice.mainSpeakers, ...m.choice.participants]) {
      if (!people.some((p) => p.speaker.key === s.key)) people.push({ speaker: s, lines: 0 });
    }
    this.markPeople.set(people);
    this.markOpen.set(true);
  }

  markSpan(): { startMs: number; endMs: number } | null {
    const l = this.markLines();
    return l.length ? { startMs: Math.min(...l.map((c) => c.startMs)), endMs: Math.max(...l.map((c) => c.endMs)) } : null;
  }

  onMarkSaved(choice: CategoryChoice): void {
    const editing = this.markEditing();
    if (editing) {
      this.marks.set(this.marks().map((m) => (m === editing ? { ...m, choice } : m)));
    } else {
      const lines = [...this.markLines()].sort((a, b) => a.startMs - b.startMs);
      this.marks.set([...this.marks(), { id: ++this.markSeq, lines, choice }].sort((a, b) => a.lines[0].startMs - b.lines[0].startMs));
      this.clearLineSelection();
    }
    this.markOpen.set(false);
  }

  removeMark(m: LineMark): void {
    this.marks.set(this.marks().filter((x) => x !== m));
    this.markOpen.set(false);
  }

  markLabel(m: LineMark): string {
    return categoryLabel(m.choice.category);
  }

  markNames(list: SpeakerRef[]): string {
    return resolveDraftSpeakers(list, this.plan().byKey).map((s) => s.name).join(', ') || '—';
  }

  private async loadEvents(): Promise<void> {
    this.eventsError.set('');
    try {
      this.events.set(await this.library.events());
    } catch (e: any) {
      this.eventsError.set(`Couldn't load events (${e?.message ?? e}).`);
    }
  }

  eventDate(e: EventOption): string {
    return e.startMs ? new Date(e.startMs).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  }

  async save(): Promise<void> {
    if (!this.file || this.saving() || !this.saveTitle.trim()) return;
    this.saving.set(true);
    this.saveError.set('');
    const p = this.project();
    const event = this.saveEvent();
    try {
      const id = await this.library.save(
        {
          videoId: p?.saved?.videoId ?? null,
          event,
          file: this.file,
          title: this.saveTitle,
          durationMs: this.durationMs(),
          language: this.language,
          lines: this.savedLineDrafts(),
          segments: this.draftSegments(),
        },
        (pct, stage) => this.zone.run(() => {
          this.savePct.set(pct);
          this.saveStage.set(stage);
        }),
      );
      this.saveOpen.set(false);
      const title = this.saveTitle.trim();
      if (p) {
        this.project.set({ ...p, name: title, saved: { videoId: id, title, event, atMs: Date.now() } });
        this.saveNow();
        this.savedNotice.set(p.saved ? 'Updated' : 'Saved');
      } else {
        this.router.navigate(['/livevideosubtitles/videos', id]);
      }
    } catch (e: any) {
      this.saveError.set(`Couldn't save the video (${e?.message ?? e}).`);
    } finally {
      this.saving.set(false);
    }
  }


  // ── Cleanup ───────────────────────────────────────────────────────────

  private reset(): void {
    this.filling.set(false);
    this.missingOpen.set(false);
    this.stopFaces();
    const url = this.videoUrl();
    if (url) URL.revokeObjectURL(url);
    this.videoUrl.set(null);
    this.videoMissing.set(false);
    this.pendingSeekMs = null;
    this.pcm = null;
    this.error.set('');
    this.autoPaused = false;
    this.buffering.set(false);
    this.positionMs.set(0);
    this.durationMs.set(0);
    this.restartSpeech();
  }

  ngOnDestroy(): void {
    this.saveNow();
    if (this.isBrowser) window.removeEventListener('pagehide', this.onPageHide);
    this.denoise.dispose();
    if (this.tick) clearInterval(this.tick);
    clearTimeout(this.followResume);
    this.playerObserver?.disconnect();
    if (this.isBrowser) document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    this.worker?.terminate();
    this.stopFaces();
    const url = this.videoUrl();
    if (url) URL.revokeObjectURL(url);
  }
}

function plainCaption(c: SpeechSegment): SpeechSegment {
  return { startMs: c.startMs, endMs: c.endMs, text: c.text, ...(c.autoText != null ? { autoText: c.autoText } : {}) };
}

function plainRef(r: SpeakerRef): SpeakerRef {
  return { key: r.key, profileId: r.profileId, name: r.name, imageUrl: r.imageUrl };
}

/** Fallback file picker (browsers that can't remember files). */
function pickWithInput(): Promise<{ file: File; handle: null } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*';
    input.onchange = () => resolve(input.files?.[0] ? { file: input.files[0], handle: null } : null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** A file name without its extension. */
function baseName(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '');
}

/** Where two sets of [start, end] ranges overlap. */
function overlapOf(a: [number, number][], b: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [s1, e1] of a)
    for (const [s2, e2] of b) {
      const s = Math.max(s1, s2);
      const e = Math.min(e1, e2);
      if (e > s) out.push([s, e]);
    }
  return out.sort((x, y) => x[0] - y[0]);
}
