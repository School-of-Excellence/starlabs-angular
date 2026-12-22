// Communication Calendar (/communicationcalendar, 2026-12-21). Approved mockup:
// specs/journals/2026-12-21-communication-calendar/mockup.html; plan specs/plans/2026-12-21-communication-calendar.md.
//
// A month calendar like the Daily Question's. Click a day: one dialog for the whole day, its blocks stacked. A block is one
// category with a time, any number of messages and its notes; the same category can be added again. A day with something in it
// opens on the View tab (the day to read, by time), an empty one on Edit. STORE ONLY: nothing on this screen sends anything.
// A block can belong to a workshop. The filter in the head is for the month and the View tab; Edit always has the whole day.
// Rules: communication-calendar.model.ts (pure, unit-tested). Reads and writes: communication-calendar.data.ts.
// Hook prefix: cmc (both dialogs are part of this component; focus is trapped in them while they are open).
import { Component, ElementRef, Injector, NgZone, OnDestroy, OnInit, PLATFORM_ID, ViewChild, afterNextRender, inject } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { A11yModule } from '@angular/cdk/a11y';
import { Firestore } from '@angular/fire/firestore';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  MonthRef, addMonths, dayKey, formatDayLong, monthOf, monthRange, monthTitle,
} from '../eiflix-daily-question/eiflix-daily-question.model';
import {
  CalendarDay, CategoriesError, Category, DayEntry, NO_WORKSHOP, Section, ViewBlock, applyPlan, buildMonth, categoriesChanged, checkCategories, defaultTitle,
  nameOf, newMessage, newSection, passes, planDay, planIsEmpty, sectionsFrom, settleTitle, toneOf, viewOf,
} from './communication-calendar.model';
import { newCategoryId, newEntryId, readCategories, readEntries, saveCategories, saveDay, usedCategory } from './communication-calendar.data';
import { CommunicationWorkshopsService } from './communication-workshops.service';
import { CommunicationPickerComponent } from './communication-picker/communication-picker.component';

interface DayEditor {
  date: string;
  title: string;
  /** What is stored, as last read. */
  loaded: DayEntry[];
  sections: Section[];
  tab: 'view' | 'edit';
  /** A tab was clicked: a late read must not switch it. */
  picked: boolean;
  /** What the View tab shows: the sections as they were when it was opened. */
  view: ViewBlock[];
  /** "Show N more" was clicked: View shows the whole day, whatever the filter. */
  all: boolean;
  /** Something was typed, added or removed: a late read must not replace it. */
  touched: boolean;
  saving: boolean;
}

interface CategoryEditor {
  loaded: Category[];
  rows: Category[];
  /** The name of a category that can't be removed because days still use it. */
  inUse: string;
  saving: boolean;
}

@Component({
  selector: 'app-communication-calendar',
  standalone: true,
  imports: [CommonModule, FormsModule, A11yModule, CommunicationPickerComponent],
  templateUrl: './communication-calendar.component.html',
  styleUrl: './communication-calendar.component.css',
})
export class CommunicationCalendarComponent implements OnInit, OnDestroy {
  private readonly firestore = inject(Firestore);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly snackBar = inject(MatSnackBar);
  readonly workshops = inject(CommunicationWorkshopsService);

  readonly weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  /** Blocks listed in a day before "+N more". */
  readonly shown = 3;
  readonly filterTop = [{ id: '', name: 'All workshops' }, { id: NO_WORKSHOP, name: 'No workshop' }];
  readonly blockTop = [{ id: '', name: 'No workshop' }];

  load: 'loading' | 'ready' | 'failed' = 'loading';
  monthLabel = '';
  days: CalendarDay[] = [];
  /** A workshop's id, NO_WORKSHOP or '' (all). */
  workshop = '';
  categories: Category[] = [];
  day: DayEditor | null = null;
  cats: CategoryEditor | null = null;

  private month: MonthRef = { year: 2026, month: 1 };
  private entries: DayEntry[] = [];
  private token = 0;
  private destroyed = false;

  @ViewChild('dialogEl') private dialogEl?: ElementRef<HTMLElement>;

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.workshops.load();
    this.goToday();
  }

  ngOnDestroy(): void { this.destroyed = true; }

  // ═══════════════════════════ the month ═══════════════════════════

  /** The browser's own day. */
  private today(): string { return dayKey(Date.now(), -new Date().getTimezoneOffset()); }

  goToday(): void { this.show(monthOf(this.today())); }
  move(n: number): void { this.show(addMonths(this.month, n)); }
  retry(): void { this.show(this.month); }

  private show(ref: MonthRef): void {
    this.month = ref;
    this.monthLabel = monthTitle(ref);
    this.entries = [];
    this.rebuild();
    void this.read();
  }

  setWorkshop(id: string): void { this.workshop = id; this.rebuild(); }

  private rebuild(): void {
    this.days = buildMonth(this.month, this.today(), this.entries.filter(e => passes(this.workshop, e.workshopid)), this.categories);
  }

  /** The categories and the month shown (`quiet`: the month on screen stays until the new one is there). */
  private async read(quiet = false): Promise<void> {
    const token = ++this.token;
    if (!quiet) this.load = 'loading';
    const { first, last } = monthRange(this.month);
    try {
      const [categories, entries] = await Promise.all([readCategories(this.firestore), readEntries(this.firestore, first, last)]);
      this.zone.run(() => {
        if (token !== this.token || this.destroyed) return;
        this.categories = categories;
        this.entries = entries;
        this.load = 'ready';
        this.rebuild();
        this.workshops.need(entries.map(e => e.workshopid));
      });
    } catch (err) {
      console.error('Communication calendar: could not load:', err);
      this.zone.run(() => { if (token === this.token && !quiet) this.load = 'failed'; });
    }
  }

  private snack(message: string, ms = 2500): void {
    this.snackBar.open(message, undefined, { duration: ms, panelClass: 'sx-snack' });
  }

  /** Trying again does not help when the database rules refuse the write (seen 2026-12-21: they allowed only new blocks). */
  private notSaved(err: unknown): void {
    if ((err as { code?: string })?.code === 'permission-denied') this.snack('Not saved. The database rules do not allow this change.', 8000);
    else this.snack('Could not save. Please try again.', 4000);
  }

  // ═══════════════════════════ a day ═══════════════════════════

  name(id: string): string { return nameOf(this.categories, id); }
  tone(id: string): number { return toneOf(this.categories, id); }

  /** Opens at once with what the month shows; a fresh read then replaces it unless something was typed already. */
  openDay(date: string): void {
    const loaded = this.entries.filter(e => e.date === date);
    const ed: DayEditor = {
      date, title: formatDayLong(date), loaded: [], sections: [], tab: 'edit', picked: false, view: [], all: false, touched: false, saving: false,
    };
    this.fill(ed, loaded);
    this.day = ed;
    this.focusDialog();
    readEntries(this.firestore, date, date).then(fresh => this.zone.run(() => {
      if (this.day !== ed || ed.touched) return;
      this.fill(ed, fresh);
    })).catch(err => console.warn('Communication calendar: could not re-read the day:', err));   // the save checks again
  }

  /** What is stored, into the dialog. */
  private fill(ed: DayEditor, loaded: DayEntry[]): void {
    ed.loaded = loaded;
    ed.sections = sectionsFrom(loaded, this.categories);
    ed.view = viewOf(ed.date, ed.sections, this.categories);
    if (!ed.picked) ed.tab = this.viewed(ed).length ? 'view' : 'edit';
    this.workshops.need(loaded.map(e => e.workshopid));
  }

  /** The blocks of the View tab that pass the filter. */
  viewed(ed: DayEditor): ViewBlock[] { return ed.all ? ed.view : ed.view.filter(b => passes(this.workshop, b.workshopid)); }

  setTab(tab: 'view' | 'edit'): void {
    const ed = this.day;
    if (!ed || ed.saving || (tab === 'view' && this.unfinishedTime())) return;
    ed.picked = true;
    ed.tab = tab;
    ed.view = viewOf(ed.date, ed.sections, this.categories);
  }

  /** A half-typed time (no AM/PM) reads as '': without this it would be lost without a word. */
  private unfinishedTime(): boolean {
    const field = this.dialogEl?.nativeElement.querySelector<HTMLInputElement>('input[type="time"]:invalid');
    if (!field) return false;
    field.focus();
    this.snack('Finish the time first, or clear it.', 4000);
    return true;
  }

  get dayDirty(): boolean {
    const ed = this.day;
    return !!ed && !planIsEmpty(planDay(ed.date, ed.loaded, ed.sections));
  }

  /** Tall enough for its text where the browser can't size the box itself (see field-sizing in the CSS). */
  rows(message: string): number { return Math.min(14, Math.max(2, message.split('\n').length)); }

  addSection(category: Category): void {
    const ed = this.day;
    if (!ed || ed.saving) return;
    ed.touched = true;
    ed.sections = [...ed.sections, newSection(newEntryId(this.firestore), category.id, ed.sections, this.workshop === NO_WORKSHOP ? '' : this.workshop)];
    this.focusBox(ed.sections.length - 1, 0);
  }

  removeSection(i: number): void {
    const ed = this.day;
    if (!ed || ed.saving) return;
    ed.touched = true;
    ed.sections = ed.sections.filter((_, j) => j !== i);
    this.focusDialog();
  }

  setMessage(section: Section, i: number, value: string): void {
    if (this.day) this.day.touched = true;
    section.messages[i].text = value;
  }

  setTime(section: Section, value: string): void {
    if (this.day) this.day.touched = true;
    section.time = value;
  }

  setBlockWorkshop(section: Section, id: string): void {
    if (this.day) this.day.touched = true;
    section.workshopid = id;
  }

  setNotes(section: Section, value: string): void {
    if (this.day) this.day.touched = true;
    section.notes = value;
  }

  /** The message's own name, or "Message N" until it has one. */
  title(section: Section, i: number): string { return section.messages[i].title ?? defaultTitle(section, i); }

  setTitle(section: Section, i: number, value: string): void {
    if (this.day) this.day.touched = true;
    section.messages[i].title = value;
  }

  /** "Message N" is selected as a whole: the first key typed replaces it. */
  startTitle(section: Section, i: number, event: FocusEvent): void {
    if (section.messages[i].title === null) (event.target as HTMLInputElement).select();
  }

  /** Left blank → "Message N" again. */
  endTitle(section: Section, i: number): void {
    if (section.messages[i]) section.messages[i].title = settleTitle(section, i);
  }

  addMessage(si: number): void {
    const ed = this.day;
    if (!ed || ed.saving) return;
    ed.touched = true;
    ed.sections[si].messages.push(newMessage());
    this.focusBox(si, ed.sections[si].messages.length - 1);
  }

  removeMessage(section: Section, i: number): void {
    const ed = this.day;
    if (!ed || ed.saving || section.messages.length < 2) return;
    ed.touched = true;
    section.messages.splice(i, 1);
    this.focusDialog();
  }

  /** `ask`: the X and Escape ask first when something would be lost; Cancel does not. */
  closeDay(ask: boolean): void {
    if (!this.day || this.day.saving) return;
    if (ask && this.dayDirty && !window.confirm('Close without saving?')) return;
    this.day = null;
  }

  async saveDay(): Promise<void> {
    const ed = this.day;
    if (!ed || ed.saving || !this.dayDirty || this.unfinishedTime()) return;
    ed.saving = true;
    const plan = planDay(ed.date, ed.loaded, ed.sections);
    try {
      const result = await saveDay(this.firestore, ed.loaded, plan);
      this.zone.run(() => {
        ed.saving = false;
        if (this.destroyed) return;
        if (result === 'changed') {
          void this.read(true);
          this.snack('Not saved. Someone else changed this day. Copy your text, close it and open it again.', 8000);
          return;
        }
        this.entries = applyPlan(this.entries, plan);
        this.rebuild();
        this.day = null;
        this.snack('Saved');
        void this.read(true);
      });
    } catch (err) {
      console.error('Communication calendar: could not save the day:', err);
      this.zone.run(() => { ed.saving = false; this.notSaved(err); });
    }
  }

  // ═══════════════════════════ categories ═══════════════════════════

  openCategories(): void {
    this.cats = { loaded: this.categories, rows: this.categories.map(c => ({ ...c })), inUse: '', saving: false };
    this.focusDialog();
  }

  get catsError(): CategoriesError { return this.cats ? checkCategories(this.cats.rows) : ''; }
  get catsDirty(): boolean { return !!this.cats && categoriesChanged(this.cats.loaded, this.cats.rows); }

  /** The colour a row gets once saved: its place in the list. */
  rowTone(i: number): number { return this.cats ? toneOf(this.cats.rows, this.cats.rows[i].id) : 0; }

  addCategory(): void {
    if (!this.cats || this.cats.saving) return;
    this.cats.rows = [...this.cats.rows, { id: newCategoryId(this.firestore), name: '' }];
    this.focusEl(`cmc-cat-${this.cats.rows.length - 1}`);
  }

  removeCategory(i: number): void {
    if (!this.cats || this.cats.saving) return;
    this.cats.inUse = '';
    this.cats.rows = this.cats.rows.filter((_, j) => j !== i);
    this.focusDialog();
  }

  closeCategories(): void {
    if (this.cats?.saving) return;
    this.cats = null;
  }

  async saveCats(): Promise<void> {
    const ed = this.cats;
    if (!ed || ed.saving || this.catsError || !this.catsDirty) return;
    ed.saving = true;
    ed.inUse = '';
    try {
      const used = await usedCategory(this.firestore, ed.loaded, ed.rows);
      if (used) {
        this.zone.run(() => {
          ed.saving = false;
          ed.inUse = used.name;
          const at = ed.loaded.findIndex(c => c.id === used.id);
          ed.rows = [...ed.rows.slice(0, at), { ...used }, ...ed.rows.slice(at)];
        });
        return;
      }
      const saved = await saveCategories(this.firestore, ed.loaded, ed.rows);
      this.zone.run(() => {
        ed.saving = false;
        if (this.destroyed) return;
        this.categories = saved;
        this.rebuild();
        this.cats = null;
        this.snack('Saved');
      });
    } catch (err) {
      console.error('Communication calendar: could not save the categories:', err);
      this.zone.run(() => { ed.saving = false; this.notSaved(err); });
    }
  }

  // ═══════════════════════════ focus ═══════════════════════════

  /** After the render, not in a setTimeout: change detection is coalesced here, so a new box may not exist yet by then. */
  private afterRender(fn: () => void): void { afterNextRender(fn, { injector: this.injector }); }
  private focusDialog(): void { this.afterRender(() => this.dialogEl?.nativeElement.focus()); }
  focusBox(si: number, mi: number): void { this.focusEl(`cmc-box-${si}-${mi}`); }
  private focusEl(id: string): void { this.afterRender(() => document.getElementById(id)?.focus()); }
}
