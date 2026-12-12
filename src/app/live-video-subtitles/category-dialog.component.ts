import { Component, EventEmitter, Input, OnInit, Output, signal } from '@angular/core';

import {
  CATEGORIES,
  CategoryId,
  PersonCount,
  SpeakerRef,
  fmtMs,
  initialsOf,
  segmentProblem,
} from './video-library';

export interface CategoryChoice {
  category: CategoryId;
  mainSpeakers: SpeakerRef[];
  participants: SpeakerRef[];
}

/**
 * "Mark category" for a set of lines: one of the eight categories, then the
 * main speakers and participants (multi-select, never both) from the people
 * who speak in those lines. Used while a video is processed and on a saved
 * video's page.
 */
@Component({
  selector: 'app-category-dialog',
  standalone: true,
  templateUrl: './category-dialog.component.html',
  styleUrls: ['./live-video-subtitles.component.css', './video-library.css'],
})
export class CategoryDialogComponent implements OnInit {
  /** People in the chosen lines, most lines first. */
  @Input({ required: true }) people: PersonCount[] = [];
  @Input({ required: true }) lineCount = 0;
  @Input() span: { startMs: number; endMs: number } | null = null;
  /** Editing an existing mark: its current choice (also shows "Remove mark"). */
  @Input() initial: CategoryChoice | null = null;
  @Input() busy = false;
  @Input() error = '';
  @Output() readonly saved = new EventEmitter<CategoryChoice>();
  @Output() readonly cancelled = new EventEmitter<void>();
  @Output() readonly removed = new EventEmitter<void>();

  readonly categories = CATEGORIES;
  readonly category = signal<CategoryId | null>(null);
  readonly main = signal<ReadonlySet<string>>(new Set());
  readonly participants = signal<ReadonlySet<string>>(new Set());
  readonly problem = signal('');

  ngOnInit(): void {
    if (this.initial) {
      this.category.set(this.initial.category);
      this.main.set(new Set(this.initial.mainSpeakers.map((s) => s.key)));
      this.participants.set(new Set(this.initial.participants.map((s) => s.key)));
    } else if (this.people[0]) {
      // The person with the most lines is the likely main speaker.
      this.main.set(new Set([this.people[0].speaker.key]));
    }
  }

  setCategory(id: CategoryId): void {
    this.category.set(id);
    this.problem.set('');
  }

  toggleMain(key: string): void {
    const main = new Set(this.main());
    const parts = new Set(this.participants());
    if (main.has(key)) main.delete(key);
    else {
      main.add(key);
      parts.delete(key);
    }
    this.main.set(main);
    this.participants.set(parts);
  }

  toggleParticipant(key: string): void {
    const main = new Set(this.main());
    const parts = new Set(this.participants());
    if (parts.has(key)) parts.delete(key);
    else {
      parts.add(key);
      main.delete(key);
    }
    this.main.set(main);
    this.participants.set(parts);
  }

  save(): void {
    const all = this.people.map((p) => p.speaker);
    const mainSpeakers = all.filter((p) => this.main().has(p.key));
    const participants = all.filter((p) => this.participants().has(p.key));
    const problem = segmentProblem(this.lineCount, this.category(), mainSpeakers, participants);
    this.problem.set(problem ?? '');
    if (!problem) this.saved.emit({ category: this.category()!, mainSpeakers, participants });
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
}
