// Communication widget (2026-12-21): "Communication" in the app bar's gear menu. Approved mockup:
// specs/journals/2026-12-21-communication-calendar/mockup-widget.html.
//
// A small floating window with what the Communication Calendar holds for one day, to copy from while filling in something
// else, e.g. the Send a notification dialog. Read only. It belongs to no screen: it stays open while screens and dialogs come
// and go, and closes with the X or when the user signs out.
//  - Not a MatDialog: a second dialog would block the first. It is a CDK overlay without a backdrop, above all the others.
//  - The filters (workshop, category) stay while the date changes; the small button counts what they let through.
//  - The day is followed live: an open widget never offers a text someone has since changed.
//  - Escape only makes it small, and never reaches the dialog under it (CDK hears keys on the body, wherever the focus is).
// Loaded on the first click (app.component imports this file on demand). Hook prefix: cmw.
import { Component, ElementRef, Injector, NgZone, OnDestroy, OnInit, ViewChild, afterNextRender, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth, authState } from '@angular/fire/auth';
import { Firestore } from '@angular/fire/firestore';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Clipboard } from '@angular/cdk/clipboard';
import { DragDropModule } from '@angular/cdk/drag-drop';
import { Overlay } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Subscription, filter } from 'rxjs';
import { addDays, dayKey, formatDayLong, isRealDay } from '../../eiflix-daily-question/eiflix-daily-question.model';
import { Category, NO_WORKSHOP, ViewBlock, passes, sectionsFrom, viewOf } from '../communication-calendar.model';
import { watchDay } from '../communication-calendar.data';
import { CommunicationWorkshopsService } from '../communication-workshops.service';
import { CommunicationPickerComponent } from '../communication-picker/communication-picker.component';

@Component({
  selector: 'app-communication-widget',
  standalone: true,
  imports: [DragDropModule, RouterLink, CommunicationPickerComponent],
  templateUrl: './communication-widget.component.html',
  styleUrl: './communication-widget.component.css',
  host: { '(keydown)': 'onKey($event)' },
})
export class CommunicationWidgetComponent implements OnInit, OnDestroy {
  private readonly firestore = inject(Firestore);
  private readonly auth = inject(Auth);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private readonly clipboard = inject(Clipboard);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly snackBar = inject(MatSnackBar);
  readonly workshops = inject(CommunicationWorkshopsService);

  @ViewChild('panel') private panel?: ElementRef<HTMLElement>;
  @ViewChild('pill') private pill?: ElementRef<HTMLElement>;

  date = '';
  state: 'loading' | 'ready' | 'error' = 'loading';
  /** The whole day; `shown`: what the filters let through. */
  blocks: ViewBlock[] = [];
  shown: ViewBlock[] = [];
  categories: Category[] = [];
  workshop = '';
  category = '';
  readonly workshopTop = [{ id: '', name: 'All workshops' }, { id: NO_WORKSHOP, name: 'No workshop' }];
  readonly categoryTop = [{ id: '', name: 'All categories' }];
  small = false;
  /** The Copy button that just worked: `<block id>/<message>/<name|text>`. */
  copied = '';

  /** Set by openCommunicationWidget. */
  close = (): void => undefined;

  private stopWatching?: () => void;
  private signedOut?: Subscription;
  private copiedTimer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    this.signedOut = authState(this.auth).pipe(filter(user => !user)).subscribe(() => this.close());
    this.workshops.load();
    this.open();
  }

  ngOnDestroy(): void {
    this.stopWatching?.();
    this.signedOut?.unsubscribe();
    clearTimeout(this.copiedTimer);
  }

  /** From the menu, also when it is already open: today, full size. */
  open(): void {
    this.goTo(this.today());
    this.setSmall(false);
  }

  get dayLabel(): string { return formatDayLong(this.date); }
  get isToday(): boolean { return this.date === this.today(); }
  private today(): string { return dayKey(Date.now(), -new Date().getTimezoneOffset()); }

  step(days: number): void { this.goTo(addDays(this.date, days)); }
  goToday(): void { this.goTo(this.today()); }
  pick(input: HTMLInputElement): void {
    if (isRealDay(input.value)) this.goTo(input.value);
    else input.value = this.date;                                        // cleared: stay on the day
  }
  /** The browser's own calendar, also when the text and not the icon is clicked. */
  showPicker(input: HTMLInputElement): void {
    try { input.showPicker?.(); } catch { /* not allowed here: the field can still be typed in */ }
  }

  goTo(date: string): void {
    this.stopWatching?.();
    this.date = date;
    this.state = 'loading';
    this.blocks = [];
    this.filter();
    this.stopWatching = watchDay(this.firestore, date,
      (entries, categories) => this.zone.run(() => {
        this.blocks = viewOf(date, sectionsFrom(entries, categories), categories);
        this.categories = categories;
        this.state = 'ready';
        this.filter();
        this.workshops.need(this.blocks.map(b => b.workshopid));
      }),
      () => this.zone.run(() => { if (this.state === 'loading') this.state = 'error'; }));
  }

  setWorkshop(id: string): void { this.workshop = id; this.filter(); }
  setCategory(id: string): void { this.category = id; this.filter(); }
  showAll(): void {
    this.workshop = this.category = '';
    this.filter();
    this.panel?.nativeElement.focus({ preventScroll: true });            // the button clicked is gone now
  }
  private filter(): void { this.shown = this.blocks.filter(b => passes(this.workshop, b.workshopid) && passes(this.category, b.category)); }

  setSmall(small: boolean): void {
    this.small = small;
    afterNextRender(() => (small ? this.pill : this.panel)?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
  }

  copy(key: string, text: string): void {
    if (!this.clipboard.copy(text)) {
      this.snackBar.open('Could not copy. Select the text and copy it yourself.', 'Close', { duration: 6000 });
      return;
    }
    this.copied = key;
    this.announcer.announce('Copied');
    clearTimeout(this.copiedTimer);
    this.copiedTimer = setTimeout(() => { this.copied = ''; }, 1600);
  }

  onKey(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Escape' && !this.small) this.setSmall(true);
  }
}

let current: CommunicationWidgetComponent | null = null;

/** Opens the widget; there is only ever one. */
export function openCommunicationWidget(overlay: Overlay): void {
  if (current) { current.open(); return; }
  const ref = overlay.create();
  ref.overlayElement.style.zIndex = '1200';                              // over dialogs and menus opened later (all 1000)
  current = ref.attach(new ComponentPortal(CommunicationWidgetComponent)).instance;
  current.close = () => { current = null; ref.dispose(); };
}
