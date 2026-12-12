import { Component, EnvironmentInjector, EventEmitter, Input, Output, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Firestore } from '@angular/fire/firestore';

import { loadProfilesCached } from './profiles';
import type { Profile } from './speakers';
import { PersonCount, SpeakerRef, fmtMs, initialsOf, profileSpeaker } from './video-library';

export interface SpeakerChoice {
  /** null = no speaker. */
  speaker: SpeakerRef | null;
  /** Every line said by the current speaker, not just this one. */
  all: boolean;
}

/**
 * "Who said this?" for one line: someone already in the video, any profile
 * (searched by name), or no speaker — optionally for every line by the same
 * person. Used while a video is processed and on a saved video's page.
 */
@Component({
  selector: 'app-speaker-picker',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './speaker-picker.component.html',
  styleUrls: ['./live-video-subtitles.component.css', './video-library.css'],
})
export class SpeakerPickerComponent {
  private readonly firestore = inject(Firestore);
  private readonly injector = inject(EnvironmentInjector);

  @Input({ required: true }) text = '';
  @Input() startMs = 0;
  @Input() current: SpeakerRef | null = null;
  /** People in this video, most lines first. */
  @Input() people: PersonCount[] = [];
  /** Lines said by the current speaker (offers "change all" when > 1). */
  @Input() sameCount = 1;
  /** Extra words for "change all" (e.g. "and later ones"). */
  @Input() allNote = '';
  @Input() busy = false;
  @Output() readonly chosen = new EventEmitter<SpeakerChoice>();
  @Output() readonly cancelled = new EventEmitter<void>();

  all = false;
  query = '';
  readonly search = signal('');
  readonly profiles = signal<Profile[] | null>(null);
  readonly loaded = signal(0);
  readonly loading = signal(false);
  readonly results = computed(() => {
    const q = this.search().trim().toLowerCase();
    const all = this.profiles();
    if (!all || q.length < 2) return [];
    return all.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 30);
  });
  readonly failed = signal('');

  onSearch(q: string): void {
    this.search.set(q);
    if (q.trim().length >= 2) this.loadProfiles();
  }

  private async loadProfiles(): Promise<void> {
    if (this.profiles() || this.loading()) return;
    this.loading.set(true);
    try {
      this.profiles.set(await loadProfilesCached(this.firestore, this.injector, (n) => this.loaded.set(n)));
    } catch (e: any) {
      this.failed.set(`Couldn't load profiles (${e?.message ?? e}).`);
    } finally {
      this.loading.set(false);
    }
  }

  pick(speaker: SpeakerRef | null): void {
    this.chosen.emit({ speaker, all: this.all });
  }

  pickProfile(p: Profile): void {
    this.pick(profileSpeaker(p.id, p.name, p.imageUrl));
  }

  fmt(ms: number): string {
    return fmtMs(ms);
  }

  initials(name: string): string {
    return initialsOf(name);
  }
}
