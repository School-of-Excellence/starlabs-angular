// EiFlix Daily Question configuration (2026-12-08). Approved mockup B:
// specs/journals/2026-12-08-eiflix-daily-question-config/mockup-b.html; plan
// specs/plans/2026-12-08-eiflix-daily-question-config.md; journal specs/journals/2026-12-08-eiflix-daily-question-config.md.
//
// Two save paths that never mix:
// - the header Save writes ONLY classify/eiflixstreak (the "Show in app" switch + the Settings tab);
// - each question saves on its own from its dialog ("Save question").
// Every rule is in eiflix-daily-question.model.ts (pure, unit-tested); the reads and writes in eiflix-daily-question.data.ts.
// Hook prefix: edq (the question dialog is part of this component; focus is trapped in it while it is open).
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
  formatDayLong, formatDayShort, isAnsweredState, isRealDay, lastEnabledDay, monthOf, monthRange, monthTitle, newDraft,
  nextFreeDay, parseSettings, planQuestionSave, questionPayload, searchPeople, settingsFingerprint, settingsSaveAllowed,
  settingsWrite, withType, zoneOptions,
} from './eiflix-daily-question.model';
import {
  countAnswers, createQuestion, deleteQuestion, readQuestionsBetween, readQuestionsFrom, readQuestionsOn, readSettings,
  updateQuestion, writeSettings,
} from './eiflix-daily-question.data';

type LoadState = 'loading' | 'ready' | 'failed';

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

  tab: 'questions' | 'settings' = 'questions';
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

  // ─────────── the question dialog ───────────
  editor: EditorState | null = null;
  private editorToken = 0;
  @ViewChild('editorEl') private editorEl?: ElementRef<HTMLElement>;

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
        this.load = 'ready';
        if (this.tab === 'settings') void this.ensurePeople();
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
      });
    } catch (err) {
      console.error('Daily question: could not reload the questions:', err);
      this.zone.run(() => { if (token === this.monthToken) this.monthLoad = 'failed'; });
    }
  }

  retryMonth(): void { void this.reloadQuestions(); }

  setTab(tab: 'questions' | 'settings'): void {
    this.tab = tab;
    if (tab === 'settings' && this.load === 'ready') void this.ensurePeople();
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
        }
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
    if (!ed) return;
    ed.draft = { ...ed.draft, enabled: false };
    ed.deleteBlocked = false;
    void this.saveQuestion();
  }
}
