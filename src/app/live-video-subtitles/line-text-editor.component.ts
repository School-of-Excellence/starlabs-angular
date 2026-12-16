import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnInit, Output, ViewChild } from '@angular/core';

import { cleanLineText } from './video-library';

/**
 * Correct the words of one subtitle line, in place in the transcript. Enter or
 * a click elsewhere saves, Esc cancels. The page closes it (so a failed save
 * can leave it open with what was typed).
 */
@Component({
  selector: 'app-line-text-editor',
  standalone: true,
  template: `
    <div class="lve-edit" (click)="$event.stopPropagation()" data-testid="lve-edit">
      <textarea
        #box
        rows="2"
        class="lve-edit-box"
        aria-label="Subtitle text"
        [value]="draft"
        [readOnly]="busy"
        (input)="draft = box.value"
        (keydown)="onKey($event)"
        (blur)="onBlur($event)"
        data-testid="lve-edit-text"
      ></textarea>
      @if (error) {
        <p class="lvs-modal-error" data-testid="lve-edit-error">{{ error }}</p>
      }
      <!-- mousedown is stopped so pressing a button doesn't count as clicking away. -->
      <div class="lve-edit-actions" (mousedown)="$event.preventDefault()">
        <button type="button" class="lvs-btn lvs-btn-small" [disabled]="busy || !clean()" (click)="save()" data-testid="lve-edit-save">
          {{ busy ? 'Saving…' : 'Save' }}
        </button>
        <button type="button" class="lvs-btn lvs-btn-text" [disabled]="busy" (click)="cancelled.emit()" data-testid="lve-edit-cancel">Cancel</button>
        @if (original) {
          <button
            type="button"
            class="lvs-btn lvs-btn-text"
            [disabled]="busy"
            [title]="'Original: ' + original"
            (click)="saved.emit(original)"
            data-testid="lve-edit-restore"
          >Restore original</button>
        }
      </div>
    </div>
  `,
  styleUrls: ['./live-video-subtitles.component.css', './video-library.css'],
  // The shared styles make their host a full page: this one sits inside a line.
  styles: [':host(app-line-text-editor) { display: block; min-height: 0; height: auto; padding: 0; background: none; }'],
})
export class LineTextEditorComponent implements OnInit, AfterViewInit {
  @Input({ required: true }) text = '';
  /** The words as transcribed, when they were changed before. */
  @Input() original: string | null = null;
  @Input() busy = false;
  @Input() error = '';
  @Output() readonly saved = new EventEmitter<string>();
  @Output() readonly cancelled = new EventEmitter<void>();

  @ViewChild('box') private box!: ElementRef<HTMLTextAreaElement>;
  draft = '';

  ngOnInit(): void {
    this.draft = this.text;
  }

  ngAfterViewInit(): void {
    const el = this.box.nativeElement;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }

  clean(): string {
    return cleanLineText(this.draft);
  }

  save(): void {
    if (this.busy || !this.clean()) return;
    if (this.clean() === cleanLineText(this.text)) this.cancelled.emit();
    else this.saved.emit(this.clean());
  }

  onKey(ev: KeyboardEvent): void {
    // Enter also confirms a word in Indian-language keyboards: that isn't "save".
    if (ev.isComposing) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      this.save();
    } else if (ev.key === 'Escape' && !this.busy) {
      ev.preventDefault();
      this.cancelled.emit();
    }
  }

  /** Clicking elsewhere keeps the change; switching to another window doesn't close it. */
  onBlur(ev: FocusEvent): void {
    if (this.busy || this.error || !document.hasFocus()) return;
    const inside = (ev.relatedTarget as HTMLElement | null)?.closest('.lve-edit');
    if (inside) return;
    if (this.clean()) this.save();
    else this.cancelled.emit();
  }
}
