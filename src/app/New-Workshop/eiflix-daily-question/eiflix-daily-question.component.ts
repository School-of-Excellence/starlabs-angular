// EiFlix Daily Question configuration (2026-12-08). Approved mockup B:
// specs/journals/2026-12-08-eiflix-daily-question-config/mockup-b.html; plan
// specs/plans/2026-12-08-eiflix-daily-question-config.md; journal specs/journals/2026-12-08-eiflix-daily-question-config.md.
//
// Two save paths that never mix:
// - the header Save writes ONLY classify/eiflixstreak (the "Show in app" switch + the Settings tab);
// - each question saves on its own from its dialog ("Save question").
// Every rule is in eiflix-daily-question.model.ts (pure, unit-tested); the reads and writes in eiflix-daily-question.data.ts.
// Hook prefix: edq (the question dialog is part of this component; focus is trapped in it while it is open).
//
// Answers (2026-12-10, mockup specs/journals/2026-12-10-eiflix-daily-question-responses/mockup.html): each question dated
// today or before shows its answer count in the calendar; the Responses tab (Option A, chosen over the first-built Option B
// dialog view) lists the month's questions dated today or before with their counts, and the picked one's answers. Rules in
// eiflix-daily-question.responses.ts (pure, unit-tested). Read when the tab opens (again on each open: the list and the
// answers already on screen stay until the new ones arrive), on a month change and on each pick.
//
// Streaks tab (2026-12-10, approved mockup specs/journals/2026-12-10-eiflix-daily-question-streaks/mockup.html): only the
// people with a streak record (ciquestions/_streaks/responses), each with the apps' status for today. Rules in
// eiflix-daily-question.streaks.ts. Read when the tab opens (again on each open; the old list stays until the new one).
import { Component, ElementRef, NgZone, OnDestroy, OnInit, PLATFORM_ID, ViewChild, inject } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { A11yModule } from '@angular/cdk/a11y';
import { Firestore } from '@angular/fire/firestore';
import { MatSnackBar } from '@angular/material/snack-bar';
import { WorkshopAccessService } from '../workshop-access/workshop-access.service';
import {
  AnswerCount, AnswersState, DEFAULT_UTC_OFFSET, DailyQuestion, DayCell, DraftCheck, MonthRef, Person, QuestionDraft,
  QuestionType, SettingsCheck, SettingsForm, TEXT_DEFAULTS, TYPE_LABEL, ZoneOption, addMonths, answersStateFrom,
  buildCalendar, checkDraft, checkSettings, chipFor, cloneForm, dayKey, deleteConfirmText, deleteDecision, draftFrom,
  formatDayLong, formatDayNoYear, formatDayShort, isAnsweredState, isDayClosed, isRealDay, lastEnabledDay, monthOf, monthRange, monthTitle, newDraft,
  nextFreeDay, parseSettings, planQuestionSave, questionPayload, searchPeople, settingsFingerprint, settingsSaveAllowed,
  settingsWrite, withType, zoneOptions,
} from './eiflix-daily-question.model';
import {
  countAnswers, createQuestion, deleteQuestion, readPeople, readQuestionDocsBetween, readQuestionsBetween, readQuestionsFrom, readQuestionsOn,
  readResponses, readSettings, readStreaks, updateQuestion, writeSettings,
} from './eiflix-daily-question.data';
import {
  OptionBar, RESP_COLUMNS, RESP_DEFAULT_SORT, RespCol, ResponseSummary, ResponseView, canHaveAnswers, countLabel, filterViews,
  hasLaterMonth, listCountLabel, optionBars, parseResponses, pickAfterLoad, responseList, responseRange, responseView,
  sortResponseViews, summarize,
} from './eiflix-daily-question.responses';
import {
  PersonInfo, STREAK_COLUMNS, STREAK_DEFAULT_SORT, StreakCol, StreakFilter, StreakView, buildStreakViews, earliestLastAnswered,
  filterStreakViews, parseStreaks, rulesFrom, sortStreakViews, streakCounts, streakQuestionsFrom,
} from './eiflix-daily-question.streaks';
import {
  DEFAULT_PAGE_SIZE, PAGE_SIZES, PageMove, SortDir, SortState, flipSort, isFirstPage, isLastPage, movePage, nextSort, pageSizeOf,
  pageSlice, rangeLabel, showsPager, sortBy, sortOf,
} from './eiflix-daily-question.table';

type LoadState = 'loading' | 'ready' | 'failed';

type Tab = 'questions' | 'responses' | 'streaks' | 'settings';

/** The Responses tab: the answers of the question picked in the list. */
interface ResponsesState {
  token: number;
  question: DailyQuestion;
  state: LoadState;
  views: ResponseView[];
  summary: ResponseSummary;
  /** Choice questions only. */
  bars: OptionBar[];
  search: string;
  /** The page shown (0-based; kept inside the pages there are when read). */
  page: number;
  /** Long text answers opened with "Show more" (profile ids). */
  expanded: Set<string>;
  /** The search and sort the cached `filtered` rows were made for. */
  filterKey: string | null;
  filtered: ResponseView[];
}

/** The sort arrows: ↑ ascending, ↓ descending, a faint ↕ on the other heads. */
const SORT_ICON: Record<SortDir | 'none', string> = {
  asc: 'M12 19V5M5 12l7-7 7 7',
  desc: 'M12 5v14M19 12l-7 7-7-7',
  none: 'M8 9l4-4 4 4M16 15l-4 4-4-4',
};

/** The Responses tab's list: one month's questions dated today or before, newest first. */
interface RespListState {
  month: MonthRef;
  state: LoadState;
  questions: DailyQuestion[];
}

/** The Streaks tab: everyone with a streak record. */
interface StreaksState {
  state: LoadState;
  views: StreakView[];
  counts: Record<StreakFilter, number>;
}

interface EditorState {
  token: number;
  draft: QuestionDraft;
  original: DailyQuestion | null;
  answers: AnswersState;
  /** The questions on the draft's date — what is known at once, then a fresh read. */
  sameDate: DailyQuestion[];
  deleteBlocked: boolean;
  saving: boolean;
  deleting: boolean;
}

@Component({
  selector: 'app-eiflix-daily-question',
  standalone: true,
  imports: [CommonModule, FormsModule, A11yModule],
  templateUrl: './eiflix-daily-question.component.html',
  styleUrl: './eiflix-daily-question.component.css',
})
export class EiflixDailyQuestionComponent implements OnInit, OnDestroy {
  private readonly firestore = inject(Firestore);
  private readonly zone = inject(NgZone);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly snackBar = inject(MatSnackBar);
  private readonly access = inject(WorkshopAccessService);

  readonly typeLabel = TYPE_LABEL;
  readonly defaults = TEXT_DEFAULTS;
  readonly weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  tab: Tab = 'questions';
  load: LoadState = 'loading';
  private loadToken = 0;
  private destroyed = false;

  // ─────────── settings (classify/eiflixstreak) ───────────
  form: SettingsForm = parseSettings(null).form;
  /** The form as loaded (or as last saved): a Save writes only the paths that differ from it. */
  private loadedForm: SettingsForm = cloneForm(this.form);
  private savedPrint = settingsFingerprint(this.form);
  /** The SAVED zone: "today" and every date key use it (what the apps use), never an unsaved edit or the browser zone. */
  private savedOffset = DEFAULT_UTC_OFFSET;
  zones: ZoneOption[] = zoneOptions(DEFAULT_UTC_OFFSET);
  saving = false;
  justSaved = false;
  private savedTimer: ReturnType<typeof setTimeout> | null = null;

  // ─────────── questions ───────────
  today = '';
  month: MonthRef = { year: 1970, month: 1 };
  monthLabel = '';
  monthLoad: LoadState = 'loading';
  cells: DayCell[] = [];
  private monthQs: DailyQuestion[] = [];
  /** Today and later: the schedule (gaps, the default date of "Add question"). */
  private futureQs: DailyQuestion[] = [];
  private monthToken = 0;
  /** Answer counts per question id, for the calendar (questions dated today or before only). */
  counts = new Map<string, AnswerCount>();
  private countToken = 0;

  // ─────────── the question dialog ───────────
  editor: EditorState | null = null;
  private editorToken = 0;
  @ViewChild('editorEl') private editorEl?: ElementRef<HTMLElement>;

  // ─────────── responses ───────────
  /** null until the tab is first opened (then today's month). */
  respMonth: MonthRef | null = null;
  respMonthLabel = '';
  respList: RespListState | null = null;
  private respListToken = 0;
  private listCountToken = 0;
  pickedId: string | null = null;
  resp: ResponsesState | null = null;
  private respToken = 0;
  /** The answers table's sort and page size: kept from question to question (each opens on its first page). */
  respSort: SortState<RespCol> = RESP_DEFAULT_SORT;
  respPageSize = DEFAULT_PAGE_SIZE;
  readonly respColumns = RESP_COLUMNS;
  readonly pageSizes = PAGE_SIZES;
  /** Names for the answers and the streaks, per profile id (null: found nowhere). Kept while the screen is open. */
  private names = new Map<string, PersonInfo>();

  // ─────────── streaks ───────────
  streaks: StreaksState | null = null;
  private streakToken = 0;
  streakFilter: StreakFilter = 'all';
  streakSearch = '';
  streakSort: SortState<StreakCol> = STREAK_DEFAULT_SORT;
  streakPageSize = DEFAULT_PAGE_SIZE;
  /** The page shown (0-based; kept inside the pages there are when read). */
  streakPageIdx = 0;
  readonly streakColumns = STREAK_COLUMNS;
  private streakKey: string | null = null;
  private streakCache: StreakView[] = [];

  // ─────────── restore any day: people ───────────
  peopleState: 'idle' | 'loading' | 'ready' = 'idle';
  private people: Person[] = [];
  private peopleById = new Map<string, Person>();
  search = '';
  searchOpen = false;
  hot = 0;
  private resultsKey = '';
  private resultsCache: Person[] = [];

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    void this.loadAll();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    if (this.savedTimer) clearTimeout(this.savedTimer);
  }

  private freshToday(): string { return dayKey(Date.now(), this.savedOffset); }

  private snack(message: string, ms = 2500): void {
    this.snackBar.open(message, undefined, { duration: ms, panelClass: 'sx-snack' });
  }

  // ═══════════════════════════ load ═══════════════════════════

  /** Settings first (its zone decides "today"), then this month and the schedule from today on. */
  private async loadAll(): Promise<void> {
    const token = ++this.loadToken;
    this.load = 'loading';
    try {
      const parsed = parseSettings(await readSettings(this.firestore));   // a missing doc = the app defaults
      const offset = parsed.form.utcoffsetminutes;
      const today = dayKey(Date.now(), offset);
      const month = monthOf(today);
      const { first, last } = monthRange(month);
      const [future, inMonth] = await Promise.all([
        readQuestionsFrom(this.firestore, today),
        readQuestionsBetween(this.firestore, first, last),
      ]);
      this.zone.run(() => {
        if (token !== this.loadToken || this.destroyed) return;
        this.form = parsed.form;
        this.loadedForm = cloneForm(parsed.form);
        this.savedPrint = settingsFingerprint(this.form);
        this.savedOffset = offset;
        this.zones = zoneOptions(offset);
        this.today = today;
        this.month = month;
        this.futureQs = future;
        this.monthQs = inMonth;
        this.monthLoad = 'ready';
        this.rebuild();
        void this.refreshCounts();
        this.load = 'ready';
        if (this.tab === 'settings') void this.ensurePeople();
        if (this.tab === 'responses') this.openResponses();
        if (this.tab === 'streaks') void this.loadStreaks();
      });
    } catch (err) {
      console.error('Daily question: could not load:', err);
      this.zone.run(() => {
        if (token !== this.loadToken || this.destroyed) return;
        this.load = 'failed';      // Save stays off: defaults are never written over live values
      });
    }
  }

  retry(): void { void this.loadAll(); }

  private rebuild(): void {
    const { first, last } = monthRange(this.month);
    const inMonth = [...this.monthQs, ...this.futureQs.filter(q => q.date >= first && q.date <= last)];
    this.cells = buildCalendar(this.month, this.today, inMonth, lastEnabledDay(this.futureQs));
    this.monthLabel = monthTitle(this.month);
  }

  private async loadMonth(): Promise<void> {
    const token = ++this.monthToken;
    const { first, last } = monthRange(this.month);
    this.monthLabel = monthTitle(this.month);
    this.monthLoad = 'loading';
    try {
      const qs = await readQuestionsBetween(this.firestore, first, last);
      this.zone.run(() => {
        if (token !== this.monthToken || this.destroyed) return;
        this.monthQs = qs;
        this.monthLoad = 'ready';
        this.rebuild();
        void this.refreshCounts();
      });
    } catch (err) {
      console.error('Daily question: could not load the month:', err);
      this.zone.run(() => { if (token === this.monthToken) this.monthLoad = 'failed'; });
    }
  }

  /** After a question was saved or deleted: the schedule and this month again. */
  private async reloadQuestions(): Promise<void> {
    const token = ++this.monthToken;
    this.today = this.freshToday();
    const { first, last } = monthRange(this.month);
    try {
      const [future, inMonth] = await Promise.all([
        readQuestionsFrom(this.firestore, this.today),
        readQuestionsBetween(this.firestore, first, last),
      ]);
      this.zone.run(() => {
        if (token !== this.monthToken || this.destroyed) return;
        this.futureQs = future;
        this.monthQs = inMonth;
        this.monthLoad = 'ready';
        this.rebuild();
        void this.refreshCounts();
      });
    } catch (err) {
      console.error('Daily question: could not reload the questions:', err);
      this.zone.run(() => { if (token === this.monthToken) this.monthLoad = 'failed'; });
    }
  }

  retryMonth(): void { void this.reloadQuestions(); }

  /**
   * Counts the answers of every question in the calendar dated today or before (all at once, aggregate reads). A failed
   * count shows `—`, never 0. Older counts stay on screen until the new ones arrive.
   */
  private async refreshCounts(): Promise<void> {
    const token = ++this.countToken;
    const today = this.today;
    const seen = new Set<string>();
    const qs = this.cells.flatMap(c => c.questions).filter(q => !seen.has(q.id) && seen.add(q.id) && canHaveAnswers(q, today));
    if (!qs.length) return;
    const results = await Promise.all(qs.map(q => countAnswers(this.firestore, q.id).then(r => [q.id, r] as const)));
    this.zone.run(() => {
      if (token !== this.countToken || this.destroyed) return;
      const next = new Map(this.counts);
      for (const [id, r] of results) next.set(id, r);
      this.counts = next;
    });
  }

  /** The calendar's count for one question ('' = none shown). */
  countFor(q: DailyQuestion): string { return countLabel(this.counts.get(q.id)); }

  setTab(tab: Tab): void {
    this.tab = tab;
    if (tab === 'settings' && this.load === 'ready') void this.ensurePeople();
    if (tab === 'responses' && this.load === 'ready') this.openResponses();
    if (tab === 'streaks' && this.load === 'ready') void this.loadStreaks();
  }

  shiftMonth(n: number): void {
    this.month = addMonths(this.month, n);
    this.today = this.freshToday();
    void this.loadMonth();
  }

  goToday(): void {
    this.today = this.freshToday();
    this.month = monthOf(this.today);
    void this.loadMonth();
  }

  // ═══════════════════════════ settings ═══════════════════════════

  get dirty(): boolean { return this.load === 'ready' && settingsFingerprint(this.form) !== this.savedPrint; }
  get settingsCheck(): SettingsCheck { return checkSettings(this.form); }
  get canSave(): boolean { return settingsSaveAllowed(this.load, this.saving, this.dirty, this.settingsCheck.ok); }
  get saveState(): 'saving' | 'dirty' | 'saved' | 'clean' {
    if (this.saving) return 'saving';
    if (this.dirty) return 'dirty';
    return this.justSaved ? 'saved' : 'clean';
  }

  toggleShow(): void {
    if (this.load !== 'ready' || this.saving) return;
    this.form = { ...this.form, enabled: !this.form.enabled };
  }

  toggleRestore(): void {
    if (this.load !== 'ready' || this.saving) return;
    this.form = { ...this.form, restoreEnabled: !this.form.restoreEnabled };
  }

  async saveSettings(): Promise<void> {
    if (!this.canSave) return;
    this.saving = true;
    const snapshot = cloneForm(this.form);
    const print = settingsFingerprint(snapshot);
    try {
      // Only what this admin changed since the load: a stale tab never writes back values someone else changed since.
      await writeSettings(this.firestore, settingsWrite(this.loadedForm, snapshot));
      this.zone.run(() => {
        // An edit made while the write ran stays "Unsaved changes".
        this.loadedForm = snapshot;
        this.savedPrint = print;
        this.justSaved = true;
        if (this.savedTimer) clearTimeout(this.savedTimer);
        this.savedTimer = setTimeout(() => this.zone.run(() => { this.justSaved = false; }), 4000);
        this.snack('Daily question saved.');
        if (snapshot.utcoffsetminutes !== this.savedOffset) {
          this.savedOffset = snapshot.utcoffsetminutes;
          void this.reloadQuestions();
          // A new zone moves "today" and every answer time: the Responses tab reads its list and answers again (review
          // 2026-12-10: the header Save is on that tab too). What is on screen stays until the new read arrives.
          if (this.tab === 'responses') this.openResponses();
        }
        // The streak statuses go by the saved settings: work them out again (the list stays on screen meanwhile).
        if (this.streaks) void this.loadStreaks();
      });
    } catch (err) {
      console.error('Daily question: could not save the settings:', err);
      this.zone.run(() => this.snack('Could not save the daily question.', 4000));
    } finally {
      this.zone.run(() => { this.saving = false; });
    }
  }

  // ─────────── restore any day ───────────

  private async ensurePeople(): Promise<void> {
    if (this.peopleState !== 'idle') return;
    this.peopleState = 'loading';
    const list = await this.access.getParticipantDirectory();   // [] on failure, never throws
    this.zone.run(() => {
      if (this.destroyed) return;
      this.people = list;
      this.peopleById = new Map(list.map(p => [p.id, p]));
      // Nothing came back (a failed read): the chips fall back to the id, and the next search tries again.
      this.peopleState = list.length ? 'ready' : 'idle';
    });
  }

  get chips(): Array<{ id: string; main: string; sub: string }> {
    return this.form.anyday.map(id => ({ id, ...chipFor(id, this.peopleById) }));
  }

  get results(): Person[] {
    const key = `${this.search}|${this.people.length}|${this.form.anyday.join(',')}`;
    if (key !== this.resultsKey) {
      this.resultsKey = key;
      this.resultsCache = searchPeople(this.people, this.search, this.form.anyday, 8);
    }
    return this.resultsCache;
  }

  onSearchFocus(): void {
    this.searchOpen = true;
    void this.ensurePeople();
  }

  onSearchInput(value: string): void {
    this.search = value;
    this.searchOpen = true;
    this.hot = 0;
  }

  onSearchKey(e: KeyboardEvent): void {
    const n = this.results.length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); this.hot = (this.hot + 1) % n; }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); this.hot = (this.hot - 1 + n) % n; }
    else if (e.key === 'Enter' && n && this.searchOpen) { e.preventDefault(); this.pickPerson(this.results[Math.min(this.hot, n - 1)]); }
    else if (e.key === 'Escape') { this.searchOpen = false; }
  }

  pickPerson(p: Person): void {
    if (!p || this.form.anyday.includes(p.id)) return;
    this.form = { ...this.form, anyday: [...this.form.anyday, p.id] };
    this.search = '';
    this.searchOpen = false;
    this.hot = 0;
  }

  removePerson(id: string): void {
    this.form = { ...this.form, anyday: this.form.anyday.filter(x => x !== id) };
  }

  // ═══════════════════════════ the question dialog ═══════════════════════════

  /** "Add question": the first day from today on without a question that is on. */
  openNew(date?: string): void {
    this.today = this.freshToday();
    this.openEditor(newDraft(date ?? nextFreeDay(this.today, this.futureQs)), null);
  }

  openQuestion(q: DailyQuestion): void {
    this.today = this.freshToday();
    this.openEditor(draftFrom(q), q);
  }

  private openEditor(draft: QuestionDraft, original: DailyQuestion | null): void {
    const token = ++this.editorToken;
    this.editor = {
      token, draft, original,
      answers: original ? 'counting' : 'none',
      sameDate: this.knownOn(draft.date),
      deleteBlocked: false, saving: false, deleting: false,
    };
    void this.refreshSameDate(draft.date);
    if (original) {
      void countAnswers(this.firestore, original.id).then(r => this.zone.run(() => {
        if (this.editor?.token === token) this.applyCount(this.editor, r);
      }));
    }
    setTimeout(() => this.editorEl?.nativeElement.focus());
  }

  /** Not while a save or delete runs: the write would still land after the dialog was gone. */
  closeEditor(): void {
    if (this.editor?.saving || this.editor?.deleting) return;
    this.editor = null;
  }

  /**
   * Answered (or not known) → the date locks; a date moved while it still looked unanswered goes back to the saved
   * one, so the dialog never sits on a locked, unsavable date.
   */
  private applyCount(ed: EditorState, r: AnswerCount): void {
    ed.answers = answersStateFrom(r);
    if (ed.original && isAnsweredState(ed.answers) && ed.draft.date !== ed.original.date) {
      ed.draft = { ...ed.draft, date: ed.original.date };
      ed.sameDate = this.knownOn(ed.original.date);
      void this.refreshSameDate(ed.original.date);
    }
  }

  private knownOn(date: string): DailyQuestion[] {
    const seen = new Set<string>();
    return [...this.monthQs, ...this.futureQs].filter(q => q.date === date && !seen.has(q.id) && seen.add(q.id));
  }

  private async refreshSameDate(date: string): Promise<void> {
    const token = this.editor?.token;
    if (!isRealDay(date)) return;
    try {
      const qs = await readQuestionsOn(this.firestore, date);
      this.zone.run(() => {
        if (!this.editor || this.editor.token !== token || this.editor.draft.date !== date) return;
        this.editor.sameDate = qs;
      });
    } catch (err) {
      console.warn('Daily question: could not check the date:', err);   // the save re-checks anyway
    }
  }

  /** Has answers, or the count is not known yet / failed. */
  get answered(): boolean { return !!this.editor && isAnsweredState(this.editor.answers); }

  /** The question's day is over: the dialog is view only (no edit, no Delete). */
  get closed(): boolean { return !!this.editor && isDayClosed(this.editor.original, this.today); }

  /**
   * Midnight (in the saved zone) passed while the dialog was open and its question's day is now over: nothing is
   * written; the dialog goes back to the saved question, view only, and says the save did not happen.
   */
  private dayClosedMeanwhile(ed: EditorState): boolean {
    if (!ed.original || !isDayClosed(ed.original, this.today)) return false;
    this.zone.run(() => {
      ed.draft = draftFrom(ed.original!);
      ed.deleteBlocked = false;
      this.snack('Could not save the question.', 4000);
    });
    return true;
  }

  /** The date can't move once the question has answers (or while that is not known). */
  get dateLocked(): boolean { return !!this.editor?.original && this.answered; }

  get check(): DraftCheck | null {
    const ed = this.editor;
    if (!ed) return null;
    return checkDraft(ed.draft, { original: ed.original, today: this.today, answered: this.answered, sameDate: ed.sameDate });
  }

  dateFace(key: string): string { return formatDayLong(key); }
  clashDay(q: DailyQuestion): string { return formatDayShort(q.date); }

  onDate(value: string): void {
    const ed = this.editor;
    if (!ed || this.dateLocked) return;
    ed.draft = { ...ed.draft, date: value || '' };
    ed.sameDate = this.knownOn(ed.draft.date);
    ed.deleteBlocked = false;
    void this.refreshSameDate(ed.draft.date);
  }

  setType(type: QuestionType): void {
    const ed = this.editor;
    if (ed) ed.draft = withType(ed.draft, type);
  }

  setOption(i: number, value: string): void {
    const ed = this.editor;
    if (!ed) return;
    const options = [...ed.draft.options];
    options[i] = value;
    ed.draft = { ...ed.draft, options };
  }

  addOption(): void {
    const ed = this.editor;
    if (ed) ed.draft = { ...ed.draft, options: [...ed.draft.options, ''] };
  }

  /** The last option row can't be removed. */
  removeOption(i: number): void {
    const ed = this.editor;
    if (!ed || ed.draft.options.length <= 1) return;
    ed.draft = { ...ed.draft, options: ed.draft.options.filter((_, j) => j !== i) };
  }

  toggleRequired(): void {
    const ed = this.editor;
    if (ed) ed.draft = { ...ed.draft, required: !ed.draft.required };
  }

  toggleEnabled(): void {
    const ed = this.editor;
    if (ed) ed.draft = { ...ed.draft, enabled: !ed.draft.enabled };
  }

  /**
   * Re-checks the date with a fresh SERVER read right before writing (two admins, or a stale calendar); a moved date is
   * re-counted too. The decision is planQuestionSave (model).
   */
  async saveQuestion(): Promise<void> {
    const ed = this.editor;
    if (!ed || ed.saving || ed.deleting) return;
    this.today = this.freshToday();
    if (this.dayClosedMeanwhile(ed)) return;
    if (!this.check?.canSave) return;
    ed.saving = true;
    const draft: QuestionDraft = { ...ed.draft, options: [...ed.draft.options] };
    try {
      const fresh = await readQuestionsOn(this.firestore, draft.date);
      // Moving a date: count again right now — an answer may have come in since the dialog opened.
      const moved = !!ed.original && draft.date !== ed.original.date;
      const recount = moved && ed.original ? await countAnswers(this.firestore, ed.original.id) : null;
      const plan = planQuestionSave(draft, ed.original, this.freshToday(), fresh, recount);
      if (plan === 'locked') {
        this.zone.run(() => { this.applyCount(ed, recount ?? { ok: false }); ed.saving = false; });
        return;
      }
      if (plan === 'blocked') {
        this.zone.run(() => {
          if (ed.draft.date === draft.date) ed.sameDate = fresh;   // the clash line shows what the fresh read found
          ed.saving = false;
        });
        return;
      }
      if (this.editor !== ed) { ed.saving = false; return; }   // the dialog is gone: write nothing
      const payload = questionPayload(draft);
      if (ed.original) await updateQuestion(this.firestore, ed.original.id, payload);
      else await createQuestion(this.firestore, payload);
      this.zone.run(() => {
        this.snack('Question saved.');
        ed.saving = false;
        if (this.editor === ed) this.editor = null;
        void this.reloadQuestions();
      });
    } catch (err) {
      console.error('Daily question: could not save the question:', err);
      this.zone.run(() => {
        this.snack('Could not save the question.', 4000);
        ed.saving = false;
      });
    }
  }

  /** Answered (or the count failed) → blocked, offer "Switch off instead"; otherwise the native confirm. */
  async deleteCurrent(): Promise<void> {
    const ed = this.editor;
    if (!ed?.original || ed.saving || ed.deleting) return;
    this.today = this.freshToday();
    if (this.dayClosedMeanwhile(ed)) return;   // a question whose day is over is never deleted (the button is hidden)
    const original = ed.original;
    ed.deleting = true;
    ed.deleteBlocked = false;
    const r = await countAnswers(this.firestore, original.id);
    if (this.editor !== ed) return;
    this.zone.run(() => this.applyCount(ed, r));
    if (deleteDecision(r) === 'blocked') {
      this.zone.run(() => {
        ed.deleteBlocked = true;
        ed.deleting = false;
      });
      return;
    }
    if (!window.confirm(deleteConfirmText(original.question))) {
      this.zone.run(() => { ed.deleting = false; });
      return;
    }
    // The confirm may have stayed open for minutes: count again, so an answer that came in meanwhile is never orphaned.
    const again = await countAnswers(this.firestore, original.id);
    if (this.editor !== ed) return;
    this.today = this.freshToday();
    if (this.dayClosedMeanwhile(ed)) {   // … and midnight may have passed while it was open
      this.zone.run(() => { ed.deleting = false; });
      return;
    }
    if (deleteDecision(again) === 'blocked') {
      this.zone.run(() => {
        this.applyCount(ed, again);
        ed.deleteBlocked = true;
        ed.deleting = false;
      });
      return;
    }
    try {
      await deleteQuestion(this.firestore, original.id);
      this.zone.run(() => {
        ed.deleting = false;
        if (this.editor === ed) this.editor = null;
        void this.reloadQuestions();
      });
    } catch (err) {
      console.error('Daily question: could not delete the question:', err);
      this.zone.run(() => {
        this.snack('Could not save the question.', 4000);
        ed.deleting = false;
      });
    }
  }

  /** From the "Answered questions can't be deleted." banner: switch it off and save. */
  switchOffInstead(): void {
    const ed = this.editor;
    if (!ed || ed.saving || ed.deleting) return;
    this.today = this.freshToday();
    if (this.dayClosedMeanwhile(ed)) return;
    ed.draft = { ...ed.draft, enabled: false };
    ed.deleteBlocked = false;
    void this.saveQuestion();
  }

  // ═══════════════════════════ Responses ═══════════════════════════

  /** Each open reads the month's list again (and then the picked question's answers); first open: today's month. */
  private openResponses(): void {
    this.today = this.freshToday();
    if (!this.respMonth || !responseRange(this.respMonth, this.today)) this.respMonth = monthOf(this.today);
    void this.loadRespList();
  }

  /**
   * The month's questions dated today or before, their counts, then the picked one's answers (the same question while it
   * is still listed, else the newest). A list already on screen for this month stays while it re-reads.
   */
  private async loadRespList(): Promise<void> {
    const month = this.respMonth;
    if (!month) return;
    const token = ++this.respListToken;
    const today = this.today;
    this.respMonthLabel = monthTitle(month);
    const prev = this.respList;
    const keep = prev?.state === 'ready' && prev.month.year === month.year && prev.month.month === month.month;
    if (!keep) this.respList = { month, state: 'loading', questions: [] };
    try {
      const range = responseRange(month, today);
      const qs = range ? await readQuestionsBetween(this.firestore, range.from, range.to) : [];
      this.zone.run(() => {
        if (token !== this.respListToken || this.destroyed) return;
        const questions = responseList(qs, today);
        this.respList = { month, state: 'ready', questions };
        void this.countList(questions);
        const pick = pickAfterLoad(questions, this.pickedId);
        if (pick) {
          void this.loadResponses(pick);
        } else {
          ++this.respToken;
          this.pickedId = null;
          this.resp = null;
        }
      });
    } catch (err) {
      console.error('Daily question: could not load the questions:', err);
      this.zone.run(() => {
        if (token !== this.respListToken || this.destroyed) return;
        if (!keep) this.respList = { month, state: 'failed', questions: [] };
      });
    }
  }

  retryRespList(): void {
    this.today = this.freshToday();
    void this.loadRespList();
  }

  /** The list's counts (aggregate reads, all at once), into the calendar's map. Older counts stay until the new ones. */
  private async countList(qs: DailyQuestion[]): Promise<void> {
    const token = ++this.listCountToken;
    if (!qs.length) return;
    const results = await Promise.all(qs.map(q => countAnswers(this.firestore, q.id).then(r => [q.id, r] as const)));
    this.zone.run(() => {
      if (token !== this.listCountToken || this.destroyed) return;
      const next = new Map(this.counts);
      for (const [id, r] of results) next.set(id, r);
      this.counts = next;
    });
  }

  get canNextRespMonth(): boolean { return !!this.respMonth && hasLaterMonth(this.respMonth, this.today); }

  shiftRespMonth(n: number): void {
    if (!this.respMonth) return;
    this.today = this.freshToday();
    if (n > 0 && !hasLaterMonth(this.respMonth, this.today)) return;
    this.respMonth = addMonths(this.respMonth, n);
    ++this.respToken;
    this.pickedId = null;
    this.resp = null;
    void this.loadRespList();
  }

  /** The list's count for one question ('' until it is known). */
  listCount(q: DailyQuestion): string { return listCountLabel(this.counts.get(q.id)); }

  rowDay(key: string): string { return formatDayNoYear(key); }

  /** A click on a row: its answers (the row already shown is not read again, unless its read failed). */
  pickQuestion(q: DailyQuestion): void {
    if (q.id === this.pickedId && this.resp && this.resp.state !== 'failed') return;
    void this.loadResponses(q);
  }

  retryResponses(): void {
    if (this.resp?.state === 'failed') void this.loadResponses(this.resp.question);
  }

  /**
   * Every answer of the question (one read), then the names not known yet; they show together. Read again for the
   * question already on screen, its answers stay (with the search) until the new ones arrive.
   */
  private async loadResponses(q: DailyQuestion): Promise<void> {
    const token = ++this.respToken;
    const prev = this.resp;
    this.pickedId = q.id;
    this.resp = prev?.question.id === q.id && prev.state === 'ready'
      ? { ...prev, token, question: q }
      : {
          token, question: q, state: 'loading', views: [], summary: summarize([]), bars: [], search: '', page: 0,
          expanded: new Set(), filterKey: null, filtered: [],
        };
    try {
      const rows = parseResponses(await readResponses(this.firestore, q.id), q.type);
      await this.resolveNames(rows.map(r => r.profileId));
      this.zone.run(() => {
        const r = this.resp;
        if (!r || r.token !== token || this.destroyed) return;
        const offset = this.savedOffset;
        this.resp = {
          ...r,
          state: 'ready',
          views: rows.map(row => responseView(row, this.names.get(row.profileId), q.date, offset)),
          summary: summarize(rows),
          bars: q.type === 'text' ? [] : optionBars(q.options, rows),
          filterKey: null,
        };
        this.counts = new Map(this.counts).set(q.id, { ok: true, count: rows.length });
      });
    } catch (err) {
      console.error('Daily question: could not load the answers:', err);
      this.zone.run(() => {
        const r = this.resp;
        if (r && r.token === token && r.state !== 'ready') this.resp = { ...r, state: 'failed' };
      });
    }
  }

  /** Looks up the people not known yet (30 ids a query). A failed lookup is not kept, so the next open tries again. */
  private async resolveNames(ids: string[]): Promise<void> {
    const todo = [...new Set(ids)].filter(id => !this.names.has(id));
    if (!todo.length) return;
    const found = await readPeople(this.firestore, todo);
    found.forEach((p, id) => this.names.set(id, p));
  }

  /** The rows matching the search, in the sort picked (all of them, not only the page shown). */
  get respFiltered(): ResponseView[] {
    const r = this.resp;
    if (!r) return [];
    const key = `${this.respSort.col}|${this.respSort.dir}|${r.search}`;
    if (r.filterKey !== key) {
      r.filterKey = key;
      r.filtered = sortResponseViews(filterViews(r.views, r.search), this.respSort);
    }
    return r.filtered;
  }

  get respRows(): ResponseView[] {
    const r = this.resp;
    return r ? pageSlice(this.respFiltered, r.page, this.respPageSize) : [];
  }

  get respShowsPager(): boolean { return showsPager(this.respFiltered.length); }
  get respRange(): string { return rangeLabel(this.resp?.page ?? 0, this.respPageSize, this.respFiltered.length); }
  get respAtFirst(): boolean { return isFirstPage(this.resp?.page ?? 0, this.respFiltered.length, this.respPageSize); }
  get respAtLast(): boolean { return isLastPage(this.resp?.page ?? 0, this.respFiltered.length, this.respPageSize); }

  onRespSearch(value: string): void {
    const r = this.resp;
    if (!r) return;
    r.search = value;
    r.page = 0;
  }

  /** A column head: sorts by it, or flips it when it is the sorted one; back to the first page. */
  sortResp(col: RespCol): void { this.setRespSort(nextSort(this.respSort, col, RESP_COLUMNS)); }
  /** The narrow screens' Sort by menu and direction button. */
  sortRespBy(col: RespCol): void { this.setRespSort(sortBy(col, RESP_COLUMNS)); }
  flipRespSort(): void { this.setRespSort(flipSort(this.respSort)); }

  private setRespSort(s: SortState<RespCol>): void {
    this.respSort = s;
    if (this.resp) this.resp.page = 0;
  }

  moveRespPage(move: PageMove): void {
    const r = this.resp;
    if (r) r.page = movePage(move, r.page, this.respFiltered.length, this.respPageSize);
  }

  setRespPageSize(n: unknown): void {
    this.respPageSize = pageSizeOf(n);
    if (this.resp) this.resp.page = 0;
  }

  expandAnswer(profileId: string): void {
    this.resp?.expanded.add(profileId);
  }

  // ═══════════════════════════ Streaks ═══════════════════════════

  /**
   * Every streak record, the enabled questions since the earliest last answer (the missed days), then the people not
   * known yet. Statuses use the SAVED settings and today in the saved zone. A list already on screen stays while it
   * re-reads; Loading only shows the first time (or after a failure).
   */
  private async loadStreaks(): Promise<void> {
    const token = ++this.streakToken;
    if (!this.streaks || this.streaks.state === 'failed') {
      this.streaks = { state: 'loading', views: [], counts: streakCounts([]) };
    }
    try {
      // One snapshot: today in the saved zone and the saved rules (a settings save starts a new load, which wins).
      const today = this.freshToday();
      const rules = rulesFrom(this.loadedForm);
      const streaks = parseStreaks(await readStreaks(this.firestore));
      const from = earliestLastAnswered(streaks);
      const docs = from && from < today ? await readQuestionDocsBetween(this.firestore, from, today) : [];
      await this.resolveNames(streaks.map(s => s.profileId));
      this.zone.run(() => {
        if (token !== this.streakToken || this.destroyed) return;
        const views = buildStreakViews(streaks, this.names, rules, today, streakQuestionsFrom(docs, today));
        this.streaks = { state: 'ready', views, counts: streakCounts(views) };
        this.streakKey = null;
      });
    } catch (err) {
      console.error('Daily question: could not load the streaks:', err);
      this.zone.run(() => {
        if (token !== this.streakToken || this.destroyed) return;
        if (this.streaks?.state !== 'ready') this.streaks = { state: 'failed', views: [], counts: streakCounts([]) };
      });
    }
  }

  retryStreaks(): void { void this.loadStreaks(); }

  setStreakFilter(f: StreakFilter): void {
    this.streakFilter = f;
    this.streakPageIdx = 0;
  }

  onStreakSearch(value: string): void {
    this.streakSearch = value;
    this.streakPageIdx = 0;
  }

  /** A column head: sorts by it, or flips it when it is the sorted one; back to the first page. */
  sortStreaks(col: StreakCol): void { this.setStreakSort(nextSort(this.streakSort, col, STREAK_COLUMNS)); }
  /** The narrow screens' Sort by menu and direction button. */
  sortStreaksBy(col: StreakCol): void { this.setStreakSort(sortBy(col, STREAK_COLUMNS)); }
  flipStreakSort(): void { this.setStreakSort(flipSort(this.streakSort)); }

  private setStreakSort(s: SortState<StreakCol>): void {
    this.streakSort = s;
    this.streakPageIdx = 0;
  }

  moveStreakPage(move: PageMove): void {
    this.streakPageIdx = movePage(move, this.streakPageIdx, this.streakFiltered.length, this.streakPageSize);
  }

  setStreakPageSize(n: unknown): void {
    this.streakPageSize = pageSizeOf(n);
    this.streakPageIdx = 0;
  }

  /** The people matching the card picked and the search, in the sort picked (all of them, not only the page shown). */
  get streakFiltered(): StreakView[] {
    const views = this.streaks?.views ?? [];
    const key = `${this.streakSort.col}|${this.streakSort.dir}|${this.streakFilter}|${this.streakSearch}`;
    if (this.streakKey !== key) {
      this.streakKey = key;
      this.streakCache = sortStreakViews(filterStreakViews(views, this.streakFilter, this.streakSearch), this.streakSort);
    }
    return this.streakCache;
  }

  get streakRows(): StreakView[] { return pageSlice(this.streakFiltered, this.streakPageIdx, this.streakPageSize); }

  get streakShowsPager(): boolean { return showsPager(this.streakFiltered.length); }
  get streakRange(): string { return rangeLabel(this.streakPageIdx, this.streakPageSize, this.streakFiltered.length); }
  get streakAtFirst(): boolean { return isFirstPage(this.streakPageIdx, this.streakFiltered.length, this.streakPageSize); }
  get streakAtLast(): boolean { return isLastPage(this.streakPageIdx, this.streakFiltered.length, this.streakPageSize); }

  // ─────────── the sort heads (both tables) ───────────

  /** The head's arrow: ↑ / ↓ on the sorted column, a faint ↕ on the others. */
  sortIcon<C extends string>(s: SortState<C>, col: C): string { return SORT_ICON[sortOf(s, col) ?? 'none']; }

  /** aria-sort on the sorted column's head only. */
  ariaSort<C extends string>(s: SortState<C>, col: C): string | null {
    const d = sortOf(s, col);
    return d === 'asc' ? 'ascending' : d === 'desc' ? 'descending' : null;
  }

  /** The direction button's arrow and name (narrow screens). */
  dirIcon(dir: SortDir): string { return SORT_ICON[dir]; }
  dirLabel(dir: SortDir): string { return dir === 'asc' ? 'Ascending' : 'Descending'; }
}
