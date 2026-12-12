import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { VideoLibraryStore } from './video-library-store';
import { CATEGORIES, CategoryEntry, mainPeopleOf, LineMatch, groupByParticipant, NO_EVENT, SavedLine, SavedVideo, Segment, VideoFilter, matchingLines, categoryLabel, eventsOf, filterVideos, fmtMs, initialsOf, speakersAcross } from './video-library';

/** Saved videos: every video uploaded with its subtitles, newest first, filterable by category and event. */
type PeopleKind = 'mainSpeakers' | 'participants';

@Component({
  selector: 'app-saved-videos',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './saved-videos.component.html',
  styleUrls: ['./live-video-subtitles.component.css', './video-library.css'],
})
export class SavedVideosComponent implements OnInit {
  private readonly store = inject(VideoLibraryStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly videos = signal<SavedVideo[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');

  readonly categories = CATEGORIES;
  readonly NO_EVENT = NO_EVENT;
  /** Selected categories (a video matches if it has any of them). */
  readonly catFilter = signal<ReadonlySet<string>>(new Set());
  /** '' = all events, 'none' = videos with no event, else an event id. */
  readonly eventFilter = signal('');
  /** Profile ids (a video matches if any of them is a participant in one of its categories). */
  readonly partFilter = signal<ReadonlySet<string>>(new Set());
  /** Profile ids (a video matches if any of them is a main speaker: marked on a category, or saying lines). */
  readonly mainFilter = signal<ReadonlySet<string>>(new Set());
  /** Which people list is open. */
  readonly peopleMenu = signal<PeopleKind | null>(null);
  readonly peopleQuery = signal('');
  readonly peopleKinds: { key: PeopleKind; label: string; any: string; note: string }[] = [
    {
      key: 'mainSpeakers',
      label: 'Main speaker',
      any: 'Any main speaker',
      note: 'Who speaks: says the subtitle lines, or is marked main speaker on a category. Their lines and the categories they lead are shown.',
    },
    {
      key: 'participants',
      label: 'Participant',
      any: 'Any participant',
      note: 'People marked as participants when categories were marked. Videos where any chosen person is a participant are shown.',
    },
  ];
  /** Lines + segments of videos, loaded when a category / speaker filter needs them. */
  private readonly detail = signal<Map<string, { lines: SavedLine[]; segments: Segment[] } | 'loading' | 'error'>>(new Map());
  /** Videos whose matching subtitles are all shown (not just the first few). */
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  readonly FIRST = 5;
  /** Videos list, or every marked category grouped by participant. */
  readonly view = signal<'videos' | 'categories'>('videos');
  /** Categories whose subtitles are open in the Categories tab (videoId/segmentId). */
  readonly openCats = signal<ReadonlySet<string>>(new Set());

  constructor() {
    // A category or speaker filter shows each video's matching subtitles: load what's needed.
    effect(() => {
      if (this.view() !== 'categories' && !this.catFilter().size && !this.partFilter().size && !this.mainFilter().size) return;
      const need = this.shown().map((v) => v.id);
      untracked(() => this.loadDetail(need.filter((id) => !this.detail().has(id))));
    });
  }

  private filter(over: Partial<VideoFilter> = {}): VideoFilter {
    return {
      categories: this.catFilter(),
      event: this.eventFilter(),
      participants: this.partFilter(),
      mainSpeakers: this.mainFilter(),
      ...over,
    };
  }

  private chosenOf(kind: PeopleKind) {
    return kind === 'participants' ? this.partFilter : this.mainFilter;
  }

  private pickOf(kind: PeopleKind): (v: SavedVideo) => { id: string; name: string }[] | null {
    return kind === 'participants' ? (v) => v.participants : (v) => mainPeopleOf(v);
  }

  /** People for a filter, with how many videos each (within the other filters). */
  private optionsOf(kind: PeopleKind) {
    const pick = this.pickOf(kind);
    const others = filterVideos(this.videos(), this.filter({ [kind]: new Set() }));
    const counts = new Map(speakersAcross(others, pick).map((p) => [p.id, p.count]));
    return speakersAcross(this.videos(), pick).map((p) => ({ ...p, count: counts.get(p.id) ?? 0 }));
  }

  private readonly partOpts = computed(() => this.optionsOf('participants'));
  private readonly mainOpts = computed(() => this.optionsOf('mainSpeakers'));

  options(kind: PeopleKind) {
    return kind === 'participants' ? this.partOpts() : this.mainOpts();
  }

  /** The open list, narrowed by the search. */
  menuOptions(kind: PeopleKind) {
    const q = this.peopleQuery().trim().toLowerCase();
    return this.options(kind).filter((p) => !q || p.name.toLowerCase().includes(q));
  }

  chosen(kind: PeopleKind): { id: string; name: string }[] {
    const names = new Map(this.options(kind).map((p) => [p.id, p.name]));
    return [...this.chosenOf(kind)()].map((id) => ({ id, name: names.get(id) ?? id }));
  }

  isChosen(kind: PeopleKind, id: string): boolean {
    return this.chosenOf(kind)().has(id);
  }

  togglePerson(kind: PeopleKind, id: string): void {
    const sig = this.chosenOf(kind);
    const next = new Set(sig());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    sig.set(next);
    this.keepInUrl();
  }

  openPeople(kind: PeopleKind): void {
    this.peopleQuery.set('');
    this.peopleMenu.set(this.peopleMenu() === kind ? null : kind);
  }

  readonly events = computed(() => eventsOf(this.videos()));
  readonly noEventCount = computed(() => this.videos().filter((v) => !v.eventId).length);
  /** How many videos have each category (within the event filter). */
  readonly catCounts = computed(() => {
    const out = new Map<string, number>();
    for (const v of filterVideos(this.videos(), this.filter({ categories: new Set() })))
      for (const c of v.categories ?? []) out.set(c, (out.get(c) ?? 0) + 1);
    return out;
  });
  readonly shown = computed(() => filterVideos(this.videos(), this.filter()));
  readonly filtering = computed(
    () =>
      this.catFilter().size > 0 ||
      !!this.eventFilter() ||
      this.partFilter().size > 0 ||
      this.mainFilter().size > 0,
  );

  async ngOnInit(): Promise<void> {
    const q = this.route.snapshot.queryParamMap;
    this.catFilter.set(new Set((q.get('categories') ?? '').split(',').filter(Boolean)));
    this.eventFilter.set(q.get('event') ?? '');
    this.partFilter.set(new Set((q.get('participants') ?? '').split(',').filter(Boolean)));
    // Older links may still say speakers=: they mean the same now.
    this.mainFilter.set(new Set([...(q.get('main') ?? '').split(','), ...(q.get('speakers') ?? '').split(',')].filter(Boolean)));
    this.view.set(q.get('view') === 'categories' ? 'categories' : 'videos');
    try {
      this.videos.set(await this.store.list());
    } catch (e: any) {
      this.error.set(`Couldn't load the saved videos (${e?.message ?? e}).`);
    } finally {
      this.loading.set(false);
    }
  }

  private async loadDetail(ids: string[]): Promise<void> {
    if (!ids.length) return;
    this.setDetail(ids, 'loading');
    for (let i = 0; i < ids.length; i += 6) {
      await Promise.all(
        ids.slice(i, i + 6).map(async (id) => {
          try {
            const [lines, segments] = await Promise.all([this.store.lines(id), this.store.segments(id)]);
            this.setDetail([id], { lines, segments });
          } catch {
            this.setDetail([id], 'error');
          }
        }),
      );
    }
  }

  private setDetail(ids: string[], value: { lines: SavedLine[]; segments: Segment[] } | 'loading' | 'error'): void {
    const next = new Map(this.detail());
    for (const id of ids) next.set(id, value);
    this.detail.set(next);
  }

  /** Each shown video's subtitles that match the filters (null while loading). */
  readonly matches = computed(() => {
    const out = new Map<string, LineMatch[] | 'loading' | 'error'>();
    const cats = this.catFilter();
    const parts = this.partFilter();
    const main = this.mainFilter();
    if (!cats.size && !parts.size && !main.size) return out;
    for (const v of this.shown()) {
      const d = this.detail().get(v.id) ?? 'loading';
      out.set(v.id, typeof d === 'string' ? d : matchingLines(d.lines, d.segments, cats, new Set(), parts, main));
    }
    return out;
  });

  /** Categories tab: still loading some videos' categories. */
  readonly catsLoading = computed(() => this.shown().some((v) => !this.detail().has(v.id) || this.detail().get(v.id) === 'loading'));

  /** Categories tab: every category of the shown videos, grouped by participant. */
  readonly groups = computed(() => {
    if (this.view() !== 'categories') return [];
    const entries: CategoryEntry[] = [];
    for (const v of this.shown()) {
      const d = this.detail().get(v.id);
      if (d && typeof d !== 'string') {
        const speakerOf = new Map(d.lines.map((l) => [l.id, l.speaker?.profileId ?? null]));
        for (const segment of d.segments) {
          const saidBy = [...new Set(segment.lineIds.map((id) => speakerOf.get(id)).filter((x): x is string => !!x))];
          entries.push({ video: v, segment, saidBy });
        }
      }
    }
    return groupByParticipant(entries, this.catFilter(), this.partFilter(), this.mainFilter());
  });

  /** Number of different categories shown in the Categories tab. */
  readonly groupedCount = computed(() => {
    const ids = new Set<string>();
    for (const g of this.groups()) for (const e of g.entries) ids.add(e.video.id + '/' + e.segment.id);
    return ids.size;
  });

  setView(v: 'videos' | 'categories'): void {
    this.view.set(v);
    this.keepInUrl();
  }

  /** The subtitles of one marked category. */
  segmentLines(e: CategoryEntry): SavedLine[] {
    const d = this.detail().get(e.video.id);
    if (!d || typeof d === 'string') return [];
    const ids = new Set(e.segment.lineIds);
    return d.lines.filter((l) => ids.has(l.id)).sort((a, b) => a.startMs - b.startMs);
  }

  catKey(e: CategoryEntry): string {
    return e.video.id + '/' + e.segment.id;
  }

  toggleCat(e: CategoryEntry): void {
    const next = new Set(this.openCats());
    const k = this.catKey(e);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    this.openCats.set(next);
  }

  names(list: { name: string }[] | undefined): string {
    return (list ?? []).map((p) => p.name).join(', ') || '—';
  }

  /** Total matching subtitles across the shown videos. */
  readonly matchTotal = computed(() => {
    let n = 0;
    for (const m of this.matches().values()) if (Array.isArray(m)) n += m.length;
    return n;
  });

  toggleExpanded(id: string): void {
    const next = new Set(this.expanded());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.expanded.set(next);
  }

  toggleCategory(id: string): void {
    const next = new Set(this.catFilter());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.catFilter.set(next);
    this.keepInUrl();
  }

  setEvent(id: string): void {
    this.eventFilter.set(id);
    this.keepInUrl();
  }

  clearFilters(): void {
    this.catFilter.set(new Set());
    this.eventFilter.set('');
    this.partFilter.set(new Set());
    this.mainFilter.set(new Set());
    this.keepInUrl();
  }

  /** Filters live in the address, so coming back from a video keeps them. */
  private keepInUrl(): void {
    const cats = [...this.catFilter()];
    const parts = [...this.partFilter()];
    const main = [...this.mainFilter()];
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        categories: cats.length ? cats.join(',') : null,
        event: this.eventFilter() || null,
        speakers: null,
        participants: parts.length ? parts.join(',') : null,
        main: main.length ? main.join(',') : null,
        view: this.view() === 'categories' ? 'categories' : null,
      },
      replaceUrl: true,
    });
  }

  initials(name: string): string {
    return initialsOf(name);
  }

  /** "Asha, Ravi +3" for a row. */
  speakerLine(v: SavedVideo, list: { name: string }[] = mainPeopleOf(v)): string {
    const head = list.slice(0, 3).map((p) => p.name).join(', ');
    return list.length > 3 ? `${head} +${list.length - 3}` : head;
  }

  label(id: string): string {
    return categoryLabel(id);
  }

  fmt(ms: number): string {
    return fmtMs(ms);
  }

  date(ms: number): string {
    return new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
}
