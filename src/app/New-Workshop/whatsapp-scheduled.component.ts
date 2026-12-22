import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, signal, afterNextRender, Injector, output } from '@angular/core';
import { sameMessage, ScheduledRow, scheduledRows, Waiting } from './whatsapp-schedule';
import { WhatsappScheduleService } from './whatsapp-schedule.service';

/**
 * "Scheduled (3)" and the list behind it: what WATI will still send, and Cancel. The list is WATI's own, so it also has what was scheduled
 * in WATI itself. The panel hangs under the nearest positioned parent, so the header it sits in is `position: relative`;
 * that header can set the button's height (`--wsc-height`), whether it moves to the right (`--wsc-push`) and how far the list is from the edge
 * (`--wsc-right`) and from the header (`--wsc-gap`).
 */
@Component({
  selector: 'app-whatsapp-scheduled',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(keydown.escape)': 'escape($event)' },
  template: `
    @if (service.on()) {
      <button type="button" class="wsc-btn" data-testid="wsc-open" aria-label="Scheduled messages" [attr.aria-expanded]="open()" (click)="open() ? close() : show()">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
        <span>Scheduled</span>@if (rows().length) {&ngsp;<b data-testid="wsc-count">{{ rows().length }}</b>}
      </button>
    }
    @if (open()) {
      <div class="wsc-panel" data-testid="wsc-panel" role="region" aria-label="Scheduled messages" tabindex="-1">
        <div class="wsc-top">
          <h3>Waiting to go out</h3>
          <button type="button" data-testid="wsc-again" [disabled]="service.loading() || busy()" (click)="load()">{{ service.loading() ? 'Reading…' : 'Refresh' }}</button>
        </div>
        <p>This is WATI's own list. A message leaves it once its time has come.</p>
        @if (note(); as said) { <p class="wsc-note" [class.wsc-problem]="service.failed() || lost()" role="status" data-testid="wsc-note">{{ said }}</p> }
        @for (row of rows(); track row.id) {
          <div class="wsc-row" data-testid="wsc-row" [class.wsc-new]="isFresh(row)">
            <div><span class="wsc-time" data-testid="wsc-time">{{ row.when }}</span>@if (row.who) {&ngsp;<span class="wsc-who">· {{ row.who }}</span>}</div>
            <small>@for (piece of row.pieces; track $index) {{{ piece }}<wbr>}</small>
            <div class="wsc-do"><button type="button" class="wsc-red" data-testid="wsc-cancel" [disabled]="busy()" (click)="edit(row)">Cancel</button></div>
            @if (editing() === row.id) {
              <div class="wsc-edit">
                <p>Cancel this message? Nobody will get it.</p>
                <button type="button" class="wsc-first" data-testid="wsc-keep" [disabled]="busy()" (click)="stopEditing()">Keep it</button>
                <button type="button" class="wsc-red" data-testid="wsc-cancel-yes" [disabled]="busy()" (click)="cancel(row)">{{ busy() ? 'Cancelling…' : 'Yes, cancel it' }}</button>
              </div>
            }
            @if (problem() && about() === row.id) { <small class="wsc-problem" role="alert" data-testid="wsc-problem">{{ problem() }}</small> }
          </div>
        }
      </div>
    }
  `,
  styles: [`
    :host { display: contents; font-family: 'DM Sans', system-ui, sans-serif; font-size: 14px; line-height: 1.45; letter-spacing: 0; color: #1f2a37; }
    * { box-sizing: border-box; letter-spacing: 0; }
    button { font: inherit; color: inherit; }
    button { cursor: pointer; }
    button[disabled] { cursor: not-allowed; opacity: .55; }
    :focus-visible { outline: 2px solid #24507a; outline-offset: 2px; }
    .wsc-btn { margin-left: var(--wsc-push, auto); min-height: var(--wsc-height, 0px); flex: none; border: 1.5px solid #cfd7e1; background: #fff; border-radius: 9px; padding: 7px 12px; font-weight: 600; font-size: 13.5px; display: inline-flex; gap: 7px; align-items: center; white-space: nowrap; }
    .wsc-btn:hover { border-color: #1a3c5e; }
    .wsc-btn svg { display: block; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    .wsc-btn b { min-width: 21px; height: 21px; border-radius: 11px; background: #1a3c5e; color: #fff; font-size: 12.5px; font-weight: 700; display: inline-grid; place-items: center; padding: 0 6px; }
    .wsc-panel { container-type: inline-size; position: absolute; top: calc(100% + var(--wsc-gap, -4px)); right: var(--wsc-right, 18px); width: min(520px, calc(100% - 2 * var(--wsc-right, 18px))); max-height: 60vh; overflow: auto; overscroll-behavior: contain; background: #fff; border: 1px solid #cfd7e1; border-radius: 12px; box-shadow: 0 16px 40px rgba(16, 37, 58, .2); padding: 14px 16px; z-index: 120; /* above a table's sticky header (100) */ }
    .wsc-panel:focus { outline: none; }
    h3 { margin: 0; font: inherit; font-size: 15px; font-weight: 700; }
    p { margin: 3px 0 0; color: #55616f; font-size: 13.5px; }
    .wsc-row { padding: 12px 0; border-top: 1px solid #e3e8ef; display: grid; grid-template-columns: 1fr auto; gap: 2px 12px; align-items: start; }
    p + .wsc-row { margin-top: 12px; }
    .wsc-time { font-weight: 700; }
    .wsc-who { color: #55616f; }
    small { grid-column: 1; color: #55616f; font-size: 13px; overflow-wrap: anywhere; }
    .wsc-new { background: #e8f6ee; margin: 0 -16px; padding: 12px 16px; }
    p + .wsc-new { margin-top: 12px; }
    .wsc-panel .wsc-problem { color: #b83227; }
    .wsc-problem { grid-column: 1 / -1; font-weight: 600; margin-top: 6px; }
    .wsc-note { margin-top: 10px; }
    .wsc-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .wsc-do { grid-column: 2; grid-row: 1 / span 2; }
    .wsc-top button, .wsc-do button, .wsc-edit button { border: 1.5px solid #cfd7e1; background: #fff; border-radius: 8px; padding: 5px 10px; font-size: 13px; font-weight: 600; color: #1a3c5e; white-space: nowrap; }
    .wsc-panel button:hover:enabled { border-color: #1a3c5e; }
    .wsc-row .wsc-red { color: #b83227; }
    .wsc-edit { grid-column: 1 / -1; display: flex; gap: 7px; align-items: center; flex-wrap: wrap; margin-top: 8px; padding: 10px 12px; background: #f4f6f9; border-radius: 9px; }
    .wsc-edit p { margin: 0 auto 0 0; color: inherit; font-size: 14px; }
    @container (max-width: 860px) { .wsc-btn span { display: none; } }
  `],
})
export class WhatsappScheduledComponent {
  readonly service = inject(WhatsappScheduleService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  /** Moves on by itself, so a message leaves the list at its time. */
  private readonly now = signal(new Date());
  readonly rows = computed(() => scheduledRows(this.service.waiting(), this.now()));

  /** Something in the list was cancelled from here. */
  readonly changed = output<void>();

  readonly open = signal(false);
  /** What was just scheduled: green until the panel is closed. */
  private readonly fresh = signal<Waiting[]>([]);
  readonly editing = signal('');
  readonly busy = signal(false);
  /** What went wrong, and with which one. */
  readonly problem = signal('');
  readonly about = signal('');

  /** It went wrong with a message that has left the list meanwhile. */
  readonly lost = computed(() => (this.rows().some(r => r.id === this.about()) ? '' : this.problem()));

  readonly note = computed(() => {
    if (this.lost()) return this.lost();
    if (this.service.failed()) return "WATI's list could not be read. Press Refresh, or look in WATI under Broadcasts.";
    if (!this.rows().length) return this.service.loading() ? 'Reading the list from WATI…' : 'Nothing is waiting to go out.';
    return this.service.cut() ? 'WATI has very many broadcasts this month, so some may be missing here.' : '';
  });

  constructor() {
    void this.service.load();
    const tick = setInterval(() => this.now.set(new Date()), 15_000);
    // A click anywhere else closes it. In the capture phase: other parts of a dialog keep their clicks to themselves. A click
    // beside the dialog is the dialog's own.
    const outside = (event: Event) => {
      const beside = event.target instanceof Element && event.target.classList.contains('cdk-overlay-backdrop');
      if (this.open() && !beside && !event.composedPath().includes(this.host.nativeElement)) this.close();
    };
    document.addEventListener('click', outside, true);
    inject(DestroyRef).onDestroy(() => { clearInterval(tick); document.removeEventListener('click', outside, true); });
  }

  show(fresh: Waiting[] = []): void {
    this.now.set(new Date());
    this.fresh.set(fresh);
    this.open.set(true);
    this.focusLater('.wsc-panel');
    void this.load();
  }

  async load(): Promise<void> {
    await this.service.load();
    await this.service.count();
  }

  close(): void {
    if (this.busy()) return;
    this.open.set(false);
    this.fresh.set([]);
    this.editing.set('');
    this.problem.set('');
  }

  escape(event: Event): void {
    if (!this.open()) return;
    event.stopPropagation();   // the dialog around it stays
    if (this.editing() && !this.busy()) this.stopEditing();
    else this.close();
  }

  isFresh(row: ScheduledRow): boolean {
    return this.fresh().some(f => sameMessage(f, row));
  }

  edit(row: ScheduledRow): void {
    this.problem.set('');
    this.editing.set(row.id);
    this.focusLater('.wsc-first');
  }

  /** The pressed button is gone with the row's question: the focus stays in the panel, so that Escape still closes only this. */
  stopEditing(): void {
    this.editing.set('');
    this.focusLater('.wsc-panel');
  }

  async cancel(row: ScheduledRow): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.problem.set('');
    this.about.set(row.id);
    const answer = await this.service.cancel(row);
    this.busy.set(false);
    this.stopEditing();
    if (answer.ok) this.changed.emit();
    else this.problem.set(answer.reason);
  }

  private focusLater(where: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(where)?.focus(), { injector: this.injector });
  }
}
