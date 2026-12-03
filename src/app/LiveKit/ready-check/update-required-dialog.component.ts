import { Component, inject } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { UpdateGateService } from './update-gate.service';

// e2e hook prefix: upd (update required). Plan 2026-12-01-call-update-gate.
@Component({
  selector: 'app-update-required-dialog',
  template: `
    <div class="upd" data-testid="upd-dialog" role="alertdialog" aria-labelledby="upd-title">
      <h3 class="upd-title" id="upd-title">A new update is available</h3>
      <p class="upd-text">Update to start the call. The page reloads — then tap the join button again.</p>
      <button class="upd-go" data-testid="upd-update" [disabled]="updating" (click)="update()">
        {{ updating ? 'Updating…' : 'Update now' }}
      </button>
      <button class="upd-later" data-testid="upd-later" [disabled]="updating" (click)="ref.close()">Not now</button>
    </div>
  `,
  styles: [`
    .upd { padding: 24px; max-width: 400px; font-family: inherit; text-align: center; }
    .upd-title { margin: 0 0 8px; font-size: 18px; font-weight: 700; }
    .upd-text { margin: 0 0 18px; color: #555; }
    .upd-go { width: 100%; padding: 12px; border: 0; border-radius: 8px; background: #2563eb; color: #fff; font-size: 16px; font-weight: 600; cursor: pointer; }
    .upd-go[disabled] { opacity: .7; cursor: default; }
    .upd-later { margin-top: 12px; border: 0; background: none; color: #6b7280; cursor: pointer; }
  `]
})
export class UpdateRequiredDialogComponent {
  ref = inject(MatDialogRef<UpdateRequiredDialogComponent>);
  private gate = inject(UpdateGateService);
  updating = false;

  update(): void {
    this.updating = true;
    this.gate.updateNow();
  }
}
