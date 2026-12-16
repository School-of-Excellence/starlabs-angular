import { ChangeDetectorRef, Component, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { CheckItem } from './precheck-recorder';
import { ReadyCheckComponent } from './ready-check.component';
import { CALL, ReadyCheckConfig, ReadyCheckResult, missingHint, statesOf } from './ready-check.config';

export interface ReadyCheckOptions {
  /** Which devices are needed: CALL (default), MIC_ONLY, DEVICE_TEST, or your own. */
  config?: ReadyCheckConfig;
  title: string;
  /** Label of the button that goes on, e.g. "Start recording". */
  action: string;
}

// The Ready check in a pop-up, opened through ReadyCheckService (plan 2026-12-16-ready-check-common-component).
// e2e hook prefix: rcd. The checks inside keep their own rck-* hooks.
@Component({
  selector: 'app-ready-check-dialog',
  imports: [CommonModule, ReadyCheckComponent],
  template: `
    <div class="rcd" data-testid="rcd-dialog" role="dialog" aria-labelledby="rcd-title">
      <header class="rcd-head">
        <h3 class="rcd-title" id="rcd-title">{{ data.title }}</h3>
        <button type="button" class="rcd-close" (click)="ref.close(null)" aria-label="Close" data-testid="rcd-close-btn"><span class="material-icons">close</span></button>
      </header>
      <div class="rcd-body">
        <app-ready-check [config]="config" (readyChange)="ready = $event" (checksChange)="checks = $event.checks"></app-ready-check>
      </div>
      <footer class="rcd-foot">
        <p class="rcd-hint" [class.ok]="ready" data-testid="rcd-hint">{{ ready ? "You're all set" : hint() }}</p>
        <div class="rcd-buttons">
          <button type="button" class="rcd-btn" [disabled]="busy" (click)="again()" data-testid="rcd-retry-btn">Check again</button>
          <button type="button" class="rcd-btn rcd-go" [disabled]="!ready" (click)="go()" data-testid="rcd-action-btn">{{ data.action }}</button>
        </div>
      </footer>
    </div>
  `,
  styles: [`
    .rcd { display: flex; flex-direction: column; max-height: 90vh; max-height: 90dvh; font-family: inherit; }
    .rcd-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 16px 20px 12px; border-bottom: 1px solid #eef0f4; flex: none; }
    .rcd-title { margin: 0; font-size: 18px; font-weight: 700; color: #111827; }
    .rcd-close { border: 0; background: none; color: #6b7280; cursor: pointer; display: inline-flex; padding: 4px; }
    .rcd-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px 20px; }
    .rcd-foot { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 20px; border-top: 1px solid #eef0f4; background: #fcfcfe; }
    .rcd-hint { margin: 0; flex: 1 1 200px; font-size: 13px; color: #b45309; line-height: 1.4; }
    .rcd-hint.ok { color: #15803d; font-weight: 500; }
    .rcd-buttons { display: flex; gap: 10px; }
    .rcd-btn { height: 40px; padding: 0 16px; border-radius: 10px; border: 1px solid #d1d5db; background: #fff; color: #374151; font-size: 14px; font-weight: 600; cursor: pointer; white-space: nowrap; }
    .rcd-btn:disabled { opacity: .55; cursor: not-allowed; }
    .rcd-go { background: #4f46e5; border-color: #4f46e5; color: #fff; }
    .rcd-go:disabled { background: #c7cbd6; border-color: #c7cbd6; opacity: 1; }
  `]
})
export class ReadyCheckDialogComponent {
  data = inject<ReadyCheckOptions>(MAT_DIALOG_DATA);
  ref = inject<MatDialogRef<ReadyCheckDialogComponent, ReadyCheckResult | null>>(MatDialogRef);
  private cdr = inject(ChangeDetectorRef);
  @ViewChild(ReadyCheckComponent) check?: ReadyCheckComponent;

  config = this.data.config ?? CALL;
  ready = false;
  busy = false;
  checks: CheckItem[] = [];

  hint(): string { return missingHint(this.config, statesOf(this.checks)); }

  async again(): Promise<void> {
    this.busy = true;
    try { await this.check?.retry(); }
    finally { this.busy = false; this.cdr.markForCheck(); }
  }

  go(): void {
    if (this.ready && this.check) this.ref.close(this.check.handoff());
  }
}
