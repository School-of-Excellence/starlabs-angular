import { Component, ElementRef, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { VideoLibraryStore } from './video-library-store';
import { CategoryChoice, CategoryDialogComponent } from './category-dialog.component';
import { LineTextEditorComponent } from './line-text-editor.component';
import { SpeakerChoice, SpeakerPickerComponent } from './speaker-picker.component';
import {
  PersonCount,
  SavedLine,
  SavedVideo,
  Segment,
  SpeakerRef,
  categoryLabel,
  correctText,
  fmtMs,
  initialsOf,
  linesToReassign,
  peopleIn,
  reassign,
  renameInSegment,
  savedSrt,
  segmentByLine,
  spanOf,
  toggleSelection,
  onPicture,
} from './video-library';

/**
 * One saved video: watch it with its subtitles, correct the speaker of any
 * line (or of every line by the same person), and select lines to mark as a
 * segment — a category plus its main speakers and participants.
 */
@Component({
  selector: 'app-saved-video',
  standalone: true,
  imports: [FormsModule, RouterLink, CategoryDialogComponent, SpeakerPickerComponent, LineTextEditorComponent],
  templateUrl: './saved-video.component.html',
  styleUrls: ['./live-video-subtitles.component.css', './video-library.css'],
})
export class SavedVideoComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly store = inject(VideoLibraryStore);

  @ViewChild('video') private videoRef?: ElementRef<HTMLVideoElement>;

  readonly video = signal<SavedVideo | null>(null);
  readonly lines = signal<SavedLine[]>([]);
  readonly segments = signal<Segment[]>([]);
  readonly videoSrc = signal<string | null>(null);
  /** The video opened from this computer (videos are not uploaded). */
  readonly localFile = signal('');
  readonly dragOver = signal(false);
  private objectUrl: string | null = null;
  readonly loading = signal(true);
  readonly error = signal('');
  readonly notice = signal('');
  readonly busy = signal(false);
  readonly positionMs = signal(0);

  readonly people = computed(() => peopleIn(this.lines()));
  readonly segByLine = computed(() => segmentByLine(this.segments()));
  readonly current = computed(() => {
    const pos = this.positionMs();
    let hit: SavedLine | null = null;
    for (const l of this.lines()) {
      if (l.startMs > pos) break;
      if (pos <= l.endMs + 700) hit = l;
    }
    return hit;
  });

  // ── Selection ──
  readonly selected = signal<ReadonlySet<string>>(new Set());
  private anchor: string | null = null;

  // ── Speaker picker ──
  readonly pickerLine = signal<SavedLine | null>(null);

  // ── Correct the words ──
  readonly editId = signal<string | null>(null);
  readonly editError = signal('');

  // ── Category dialog ──
  readonly catOpen = signal(false);
  readonly catEditing = signal<Segment | null>(null);
  readonly catLineIds = signal<string[]>([]);
  readonly catError = signal('');
  /** People to choose from: whoever speaks in the chosen lines (plus anyone the segment already lists). */
  readonly catPeople = computed<PersonCount[]>(() => {
    const ids = new Set(this.catLineIds());
    const list = peopleIn(this.lines().filter((l) => ids.has(l.id)));
    const seg = this.catEditing();
    if (seg) {
      for (const s of [...seg.mainSpeakers, ...seg.participants]) {
        if (!list.some((p) => p.speaker.key === s.key)) list.push({ speaker: s, lines: 0 });
      }
    }
    return list;
  });
  readonly catSpan = computed(() => spanOf(this.lines(), new Set(this.catLineIds())));

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    try {
      const video = await this.store.get(id);
      if (!video) {
        this.error.set('This video was not found. It may have been removed.');
        return;
      }
      this.video.set(video);
      const [lines, segments] = await Promise.all([this.store.lines(id), this.store.segments(id)]);
      this.lines.set(lines);
      this.segments.set(segments);
      // Opened from a subtitle in Saved videos: start at that line.
      const from = lines.find((l) => l.id === this.route.snapshot.queryParamMap.get('line'));
      if (from) {
        this.startMs = from.startMs;
        this.positionMs.set(from.startMs);
        setTimeout(() => document.querySelector('.lvv-line.lvs-line-now')?.scrollIntoView({ block: 'center' }), 100);
      }
      // Older saves kept an uploaded copy; new ones are opened from the computer.
      if (video.videoPath) this.videoSrc.set(await this.store.url(video.videoPath));
    } catch (e: any) {
      this.error.set(`Couldn't load this video (${e?.message ?? e}).`);
    } finally {
      this.loading.set(false);
    }
  }

  // ── Playback ──

  onVideoFile(ev: Event): void {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) this.openFile(file);
  }

  onDrop(ev: DragEvent): void {
    ev.preventDefault();
    this.dragOver.set(false);
    const file = ev.dataTransfer?.files?.[0];
    if (file) this.openFile(file);
  }

  /** Watch the saved subtitles over a video file from this computer. */
  openFile(file: File): void {
    const v = this.video();
    if (!file.type.startsWith('video/')) {
      this.notice.set('That file is not a video.');
      return;
    }
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = URL.createObjectURL(file);
    this.videoSrc.set(this.objectUrl);
    this.localFile.set(file.name);
    if (v && (file.name !== v.fileName || (v.sizeBytes && file.size !== v.sizeBytes))) {
      this.notice.set(`This isn't the file that was saved (${v.fileName}) — the subtitles may not line up.`);
    }
  }

  ngOnDestroy(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
  }

  /** Where to start when the video file is opened (a line picked in Saved videos). */
  private startMs = 0;

  onMeta(v: HTMLVideoElement): void {
    if (this.startMs) v.currentTime = this.startMs / 1000;
  }

  onTime(v: HTMLVideoElement): void {
    this.positionMs.set(Math.round(v.currentTime * 1000));
  }

  seek(ms: number): void {
    const v = this.videoRef?.nativeElement;
    if (v) v.currentTime = ms / 1000;
    this.positionMs.set(ms);
  }

  isCurrent(l: SavedLine): boolean {
    return this.current()?.id === l.id;
  }

  // ── Selection ──

  toggle(l: SavedLine, ev: MouseEvent): void {
    ev.stopPropagation();
    const locked = new Set(this.segByLine().keys());
    this.selected.set(toggleSelection(this.selected(), this.lines().map((x) => x.id), l.id, this.anchor, ev.shiftKey, locked));
    this.anchor = l.id;
  }

  clearSelection(): void {
    this.selected.set(new Set());
    this.anchor = null;
  }

  // ── Speaker picker ──

  openPicker(l: SavedLine, ev: Event): void {
    ev.stopPropagation();
    this.pickerLine.set(l);
  }

  closePicker(): void {
    if (!this.busy()) this.pickerLine.set(null);
  }

  /** A click anywhere on the picture plays / pauses (not the control bar). */
  onPlayerClick(ev: MouseEvent): void {
    const v = this.videoRef?.nativeElement;
    if (!v || !onPicture(ev, v)) return;
    if (v.paused) v.play().catch(() => undefined);
    else v.pause();
  }

  when(ms: number): string {
    return new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  /** How many lines "every line by this speaker" would change. */
  sameSpeakerCount(l: SavedLine): number {
    return l.speaker ? this.lines().filter((x) => x.speaker?.key === l.speaker!.key).length : 1;
  }

  /** Give the picker's line (or every line by the same speaker) a new speaker. */
  async choose({ speaker: to, all }: SpeakerChoice): Promise<void> {
    const line = this.pickerLine();
    const video = this.video();
    if (!line || !video || this.busy()) return;
    const before = this.lines();
    const beforeSegs = this.segments();
    const targets = linesToReassign(before, line, all);
    const ids = new Set(targets.map((l) => l.id));
    const next = reassign(before, ids, to);
    const fromKey = line.speaker?.key ?? null;
    let changed: Segment[] = [];
    if (all && fromKey && fromKey !== to?.key) {
      const renamed = beforeSegs.map((s) => renameInSegment(s, fromKey, to));
      changed = renamed.filter((s, i) => JSON.stringify(s) !== JSON.stringify(beforeSegs[i]));
      this.segments.set(renamed);
    }
    this.lines.set(next);
    this.busy.set(true);
    try {
      await this.store.setSpeaker(video, [...ids], to, next, changed);
      this.pickerLine.set(null);
      this.notice.set(
        `${ids.size === 1 ? '1 line' : `${ids.size} lines`} now ${to ? `said by ${to.name}` : 'without a speaker'}.`,
      );
    } catch (e: any) {
      this.lines.set(before);
      this.segments.set(beforeSegs);
      this.notice.set(`Couldn't change the speaker (${e?.message ?? e}).`);
    } finally {
      this.busy.set(false);
    }
  }

  // ── Correct the words ──

  startEdit(l: SavedLine, ev: Event): void {
    ev.stopPropagation();
    if (this.busy()) return;
    this.videoRef?.nativeElement.pause();
    this.editError.set('');
    this.editId.set(l.id);
  }

  cancelEdit(): void {
    if (!this.busy()) this.editId.set(null);
  }

  async saveText(l: SavedLine, text: string): Promise<void> {
    const video = this.video();
    if (!video || this.busy() || this.editId() !== l.id) return;
    const fixed: SavedLine = { ...l, ...correctText(l, text) };
    const next = this.lines().map((x) => (x.id === l.id ? fixed : x));
    this.busy.set(true);
    this.editError.set('');
    try {
      await this.store.setText(video, fixed, l.text, next);
      this.lines.set(next);
      this.editId.set(null);
      this.notice.set('Subtitle text saved.');
    } catch (e: any) {
      // Left open with what was typed, to try again.
      this.editError.set(`Couldn't save the text (${e?.message ?? e}).`);
    } finally {
      this.busy.set(false);
    }
  }

  /** What was changed by hand on a line ('' = nothing). */
  editedNote(l: SavedLine): string {
    return [l.edited ? 'Speaker changed by hand.' : '', l.autoText ? `Words corrected by hand. Original: ${l.autoText}` : '']
      .filter(Boolean)
      .join(' ');
  }

  // ── Category dialog ──

  openCategory(): void {
    const ids = this.lines().filter((l) => this.selected().has(l.id)).map((l) => l.id);
    if (!ids.length) return;
    this.catEditing.set(null);
    this.catLineIds.set(ids);
    this.catError.set('');
    this.catOpen.set(true);
  }

  editSegment(seg: Segment): void {
    this.catEditing.set(seg);
    this.catLineIds.set(seg.lineIds);
    this.catError.set('');
    this.catOpen.set(true);
  }

  closeCategory(): void {
    if (!this.busy()) this.catOpen.set(false);
  }

  async saveCategory(choice: CategoryChoice): Promise<void> {
    const video = this.video();
    if (!video || this.busy()) return;
    const lineIds = this.catLineIds();
    const span = this.catSpan()!;
    const editing = this.catEditing();
    const seg: Segment = { id: editing?.id ?? '', ...choice, lineIds, startMs: span.startMs, endMs: span.endMs };
    this.busy.set(true);
    try {
      const id = await this.store.saveSegment(video, { ...seg, id: editing?.id });
      const saved = { ...seg, id };
      this.segments.set(
        [...this.segments().filter((s) => s.id !== id), saved].sort((a, b) => a.startMs - b.startMs),
      );
      this.catOpen.set(false);
      if (!editing) this.clearSelection();
      this.notice.set(`${this.count(lineIds.length, 'line')} marked as ${categoryLabel(saved.category)}.`);
    } catch (e: any) {
      this.catError.set(`Couldn't save (${e?.message ?? e}).`);
    } finally {
      this.busy.set(false);
    }
  }

  async deleteSegment(seg: Segment): Promise<void> {
    const video = this.video();
    if (!video || this.busy()) return;
    if (!confirm(`Remove the ${categoryLabel(seg.category)} mark from these ${seg.lineIds.length} lines? The lines stay.`)) return;
    this.busy.set(true);
    try {
      await this.store.deleteSegment(video, seg);
      this.segments.set(this.segments().filter((s) => s.id !== seg.id));
      this.catOpen.set(false);
    } catch (e: any) {
      this.notice.set(`Couldn't remove it (${e?.message ?? e}).`);
    } finally {
      this.busy.set(false);
    }
  }

  // ── Export ──

  downloadSrt(): void {
    const v = this.video();
    if (!v) return;
    const blob = new Blob([savedSrt(this.lines())], { type: 'application/x-subrip' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${v.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'subtitles'}.srt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ── Display helpers ──

  label(id: string): string {
    return categoryLabel(id);
  }

  fmt(ms: number): string {
    return fmtMs(ms);
  }

  initials(name: string): string {
    return initialsOf(name);
  }

  count(n: number, word: string): string {
    return `${n} ${word}${n === 1 ? '' : 's'}`;
  }

  names(list: SpeakerRef[]): string {
    return list.map((s) => s.name).join(', ') || '—';
  }
}
