import { CommonModule } from '@angular/common';
import { Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

// ── confirm one manual video-link change ─────────────────────────────────────────────────

export interface VideoChangeConfirmData {
  participant: string;
  /** What is saved now, e.g. "SE Apr 19 · 2025-04-19 (auto)" or "no link". */
  from: string;
  /** What will be saved, e.g. "SE Mar 8 · 2025-03-08 (manual)" or "no link (manual)". */
  to: string;
  /** true when the change makes the row manual (protected from re-mapping). */
  manual: boolean;
}

/** Every manual SE-video change (paste, Use this, Clear link, Back to auto) asks here first. */
@Component({
  selector: 'app-sem-video-confirm',
  standalone: true,
  imports: [CommonModule, MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Change the SE video link?</h2>
    <mat-dialog-content class="body">
      <div class="who" data-testid="sem-vc-participant">{{ d.participant }}</div>
      <div class="lbl">Saved now</div>
      <div class="val" data-testid="sem-vc-from">{{ d.from }}</div>
      <div class="lbl">Will be saved</div>
      <div class="val to" data-testid="sem-vc-to">{{ d.to }}</div>
      <p class="note" *ngIf="d.manual" data-testid="sem-vc-manual-note">
        <mat-icon>lock</mat-icon>
        Manual links are kept when the event mapping changes, unless you approve the new match.
      </p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button data-testid="sem-vc-cancel" [mat-dialog-close]="false">Cancel</button>
      <button mat-flat-button color="primary" data-testid="sem-vc-confirm" [mat-dialog-close]="true">Confirm</button>
    </mat-dialog-actions>
  `,
  styles: [`
    .body { font-size: 13px; min-width: 380px; }
    .who { font-weight: 600; margin-bottom: 8px; }
    .lbl { font-size: 11.5px; color: #6b7280; margin-top: 6px; }
    .val { padding: 4px 8px; background: #f8fafc; border-radius: 4px; word-break: break-word; }
    .val.to { background: #eff6ff; }
    .note { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; color: #92400e; margin-top: 12px; }
    .note mat-icon { font-size: 16px; width: 16px; height: 16px; }
  `],
})
export class VideoChangeConfirmDialog {
  constructor(@Inject(MAT_DIALOG_DATA) public d: VideoChangeConfirmData) {}
}

// ── approve re-mapping over manual links, one participant at a time ──────────────────────

export interface VideoConflictItem {
  key: string;
  participant: string;
  manualNow: string;
  newMatch: string;
}
export interface VideoConflictData { items: VideoConflictItem[]; }

/** Returns the keys the operator chose "Use new" for (empty = keep every manual link); undefined = cancelled. */
@Component({
  selector: 'app-sem-video-approve',
  standalone: true,
  imports: [CommonModule, MatDialogModule, MatButtonModule, MatIconModule],
  template: `
    <h2 mat-dialog-title>Manual video links that the new mapping would change</h2>
    <mat-dialog-content class="body">
      <p class="hint">These were set by hand. Choose for each participant; nothing changes until you press Apply.</p>
      <table class="t">
        <thead><tr><th>Participant</th><th>Manual now</th><th>New match</th><th></th></tr></thead>
        <tbody>
          <tr *ngFor="let it of d.items" data-testid="sem-va-row" [class.use]="useNew.has(it.key)">
            <td data-testid="sem-va-name">{{ it.participant }}</td>
            <td>{{ it.manualNow }}</td>
            <td>{{ it.newMatch }}</td>
            <td class="act">
              <button mat-stroked-button data-testid="sem-va-keep" [class.on]="!useNew.has(it.key)" (click)="useNew.delete(it.key)">Keep manual</button>
              <button mat-stroked-button data-testid="sem-va-use" [class.on]="useNew.has(it.key)" (click)="useNew.add(it.key)">Use new</button>
            </td>
          </tr>
        </tbody>
      </table>
    </mat-dialog-content>
    <mat-dialog-actions>
      <button mat-button data-testid="sem-va-keep-all" (click)="useNew.clear()">Keep all</button>
      <button mat-button data-testid="sem-va-use-all" (click)="useAll()">Use new for all</button>
      <span class="spacer"></span>
      <button mat-button data-testid="sem-va-cancel" [mat-dialog-close]="undefined">Cancel</button>
      <button mat-flat-button color="primary" data-testid="sem-va-apply" (click)="apply()">
        Apply ({{ useNew.size }} change{{ useNew.size === 1 ? '' : 's' }})
      </button>
    </mat-dialog-actions>
  `,
  styles: [`
    .body { font-size: 13px; }
    .hint { color: #4b5563; font-size: 12.5px; margin: 0 0 8px; }
    .t { border-collapse: collapse; width: 100%; }
    .t th, .t td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    .t th { font-size: 12px; color: #6b7280; }
    tr.use td { background: #eff6ff; }
    .act { white-space: nowrap; }
    .act button { margin-left: 4px; }
    .act button.on { background: #1e40af; color: #fff; }
    .spacer { flex: 1; }
  `],
})
export class VideoConflictDialog {
  useNew = new Set<string>();
  constructor(@Inject(MAT_DIALOG_DATA) public d: VideoConflictData, private ref: MatDialogRef<VideoConflictDialog, string[]>) {}
  useAll(): void { this.d.items.forEach((i) => this.useNew.add(i.key)); }
  apply(): void { this.ref.close([...this.useNew]); }
}
