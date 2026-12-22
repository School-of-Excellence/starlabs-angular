// A dropdown for the Communication Calendar and its widget (2026-12-21): the workshop of a block, the filters. With `search`, a
// field to find a row by typing; the browser's own <select> has none, and there are many workshops, some with the same title.
//
// The list is a CDK overlay one step above the widget's (z-index 1201 over 1200), so it opens over dialogs and over the widget.
// Keys pressed in it stay in it: Escape closes the list, never the dialog or the widget under it.
// Hook prefix: cpk. There are several on a screen: address one through the hook on its host element.
import { Component, ElementRef, EventEmitter, Injector, Input, NgZone, OnChanges, OnDestroy, Output, ViewChild, afterNextRender, inject } from '@angular/core';
import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { Option, findOptions } from '../communication-calendar.model';

let count = 0;

@Component({
  selector: 'app-communication-picker',
  standalone: true,
  imports: [CdkConnectedOverlay, CdkOverlayOrigin],
  templateUrl: './communication-picker.component.html',
  styleUrl: './communication-picker.component.css',
})
export class CommunicationPickerComponent implements OnChanges, OnDestroy {
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);

  /** What it is for, for screen readers: "Workshop of Wati". */
  @Input({ required: true }) label = '';
  @Input() value = '';
  /** Always first and never searched: "All workshops", "No workshop". */
  @Input() top: readonly Option[] = [];
  @Input() options: readonly Option[] = [];
  /** The search field's placeholder; '' = no search field. */
  @Input() search = '';
  /** Shown for a value that is not in the list (any more). */
  @Input() missing = '';
  @Input() state: 'loading' | 'ready' | 'failed' = 'ready';
  @Input() disabled = false;
  @Output() readonly valueChange = new EventEmitter<string>();
  @Output() readonly retry = new EventEmitter<void>();

  @ViewChild('trigger') private trigger?: ElementRef<HTMLElement>;
  @ViewChild('panel') private panel?: ElementRef<HTMLElement>;
  @ViewChild(CdkConnectedOverlay) private overlay?: CdkConnectedOverlay;

  readonly id = `cpk-${++count}`;
  readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 4 },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
    { originX: 'end', originY: 'top', overlayX: 'end', overlayY: 'bottom', offsetY: -4 },
  ];
  isOpen = false;
  find = '';
  rows: Option[] = [];
  /** The row the keys are on. */
  active = 0;

  ngOnChanges(): void {
    if (this.disabled) this.close(false);
    if (this.isOpen) this.list();
  }

  ngOnDestroy(): void { this.listen(false); }

  get text(): string {
    const row = this.top.find(o => o.id === this.value) ?? this.options.find(o => o.id === this.value);
    return row?.name ?? (this.state === 'ready' ? this.missing : this.state === 'loading' ? 'Loading…' : 'Could not load');
  }

  toggle(): void {
    if (this.isOpen) { this.close(true); return; }
    this.find = '';
    this.list();
    this.active = Math.max(0, this.rows.findIndex(o => o.id === this.value));
    this.isOpen = true;
    this.listen(true);
  }

  attached(): void {
    const ref = this.overlay?.overlayRef;
    if (ref) ref.hostElement.style.zIndex = '1201';
    this.afterRender(() => {
      this.panel?.nativeElement.querySelector<HTMLElement>(this.search ? 'input' : '[role="listbox"]')?.focus({ preventScroll: true });
      this.reveal();
    });
  }

  /** `refocus`: back to the button; not when something else was clicked. */
  close(refocus: boolean): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.listen(false);
    if (refocus) this.trigger?.nativeElement.focus({ preventScroll: true });
  }

  type(event: Event): void {
    this.find = (event.target as HTMLInputElement).value;
    this.list();
    this.active = 0;
  }

  choose(option: Option): void {
    this.close(true);
    if (option.id !== this.value) this.valueChange.emit(option.id);
  }

  onKey(event: KeyboardEvent): void {
    event.stopPropagation();
    const last = this.rows.length - 1;
    const to = { ArrowDown: Math.min(last, this.active + 1), ArrowUp: Math.max(0, this.active - 1) }[event.key];
    if (event.key === 'Escape') { event.preventDefault(); this.close(true); }
    else if (event.key === 'Tab') this.close(true);                                  // the browser then goes on from the button
    else if (to !== undefined) { event.preventDefault(); this.active = Math.max(0, to); this.afterRender(() => this.reveal()); }
    else if (event.key === 'Enter' && !event.isComposing && !(event.target as HTMLElement).closest('button')) {
      event.preventDefault();
      if (this.rows[this.active]) this.choose(this.rows[this.active]);
    }
  }

  private list(): void {
    this.rows = [...(this.find.trim() ? [] : this.top), ...findOptions(this.options, this.find)];
    this.active = Math.max(0, Math.min(this.active, this.rows.length - 1));
  }

  private afterRender(fn: () => void): void { afterNextRender(fn, { injector: this.injector }); }
  private reveal(): void { this.panel?.nativeElement.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' }); }

  /** A press anywhere else closes it, also on the widget's title before it is dragged. */
  private readonly outside = (event: Event): void => {
    const at = event.target as Node;
    if (this.panel?.nativeElement.contains(at) || this.trigger?.nativeElement.contains(at)) return;
    this.zone.run(() => this.close(false));
  };
  private listen(on: boolean): void {
    if (typeof document === 'undefined') return;
    document[on ? 'addEventListener' : 'removeEventListener']('pointerdown', this.outside, true);
  }
}
